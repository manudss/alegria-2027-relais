#!/usr/bin/env python3
"""Pousse vers l'intranet les messages que Mailman a acceptes.

Mailman remet chaque message accepte a son archiveur : l'archiveur « prototype » ecrit le
message brut dans une Maildir par liste. Ce programme la relit et le poste a l'intranet, qui
tient l'archive et l'affiche aux membres de la liste.

Regles :
- l'ingestion est idempotente cote intranet (cle liste + identifiant de message) : rejouer un
  message n'ecrit pas de doublon, donc un echec reseau se rattrape au passage suivant ;
- un echec ne remonte jamais dans la file de Mailman : le fichier reste dans la Maildir et
  sera repris ;
- un message archive avec succes est deplace hors de la Maildir (sous-dossier `archived/`),
  ce qui evite de le reposter a chaque passage.
"""

import email
import email.policy
import html
import json
import os
import re
import shutil
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from email.utils import parseaddr, parsedate_to_datetime

ARCHIVE_ROOT = os.environ.get('ALEGRIA_ARCHIVE_ROOT', '/opt/mailman/var/archives')
API_URL = os.environ.get('ALEGRIA_ARCHIVE_API', 'http://api:3000/api/mailing-lists/archive')
SECRET_FILE = os.environ.get('ALEGRIA_ARCHIVE_SECRET_FILE', '/etc/alegria-archiver/secret')
INTERVAL_SECONDS = int(os.environ.get('ALEGRIA_ARCHIVE_INTERVAL_SECONDS', '60'))
TIMEOUT_SECONDS = int(os.environ.get('ALEGRIA_ARCHIVE_TIMEOUT_SECONDS', '15'))
# Un message qui echoue sans arret (contrat refuse, message illisible) ne doit pas tourner
# indefiniment : il part en quarantaine apres ce nombre de passages, avec une ligne de journal.
MAX_ATTEMPTS = int(os.environ.get('ALEGRIA_ARCHIVE_MAX_ATTEMPTS', '10'))
# Les copies deja poussees et les quarantaines ne restent pas : sans rotation la Maildir
# grossirait sans fin sur le disque de l'hote. L'intranet garde l'archive qui compte.
ARCHIVED_RETENTION_DAYS = int(os.environ.get('ALEGRIA_ARCHIVE_RETENTION_DAYS', '30'))
FAILED_RETENTION_DAYS = int(os.environ.get('ALEGRIA_ARCHIVE_FAILED_RETENTION_DAYS', '90'))


def log(message):
    print(f'{datetime.now(timezone.utc).isoformat()} {message}', flush=True)


def secret():
    with open(SECRET_FILE, encoding='utf-8') as handle:
        return handle.read().strip()


def text_body(message):
    """Corps texte du message : la premiere partie text/plain, sinon le HTML aplati."""
    if message.is_multipart():
        for part in message.walk():
            if part.get_content_maintype() != 'text':
                continue
            if part.get_content_subtype() == 'plain':
                return part.get_content().strip()
        for part in message.walk():
            if part.get_content_maintype() == 'text':
                return html.unescape(re.sub(r'<[^>]+>', ' ', part.get_content())).strip()
        return ''
    if message.get_content_maintype() == 'text':
        return message.get_content().strip()
    return ''


def attachment_names(message):
    names = []
    if not message.is_multipart():
        return names
    for part in message.walk():
        if part.get_content_maintype() == 'text':
            continue
        name = part.get_filename()
        if name:
            names.append(name)
    return names


def payload(list_name, message):
    sender_name, sender_address = parseaddr(message.get('From', ''))
    date = message.get('Date')
    try:
        stamp = parsedate_to_datetime(date).astimezone(timezone.utc)
    except (TypeError, ValueError):
        stamp = datetime.now(timezone.utc)
    body = {
        'list': list_name,
        'messageId': (message.get('Message-ID') or '').strip(),
        'subject': (message.get('Subject') or '').strip(),
        'from': sender_address,
        'date': stamp.isoformat().replace('+00:00', 'Z'),
        'body': text_body(message),
    }
    if sender_name:
        body['fromName'] = sender_name
    reply_to = (message.get('In-Reply-To') or '').strip()
    if reply_to:
        body['inReplyTo'] = reply_to
    names = attachment_names(message)
    if names:
        body['attachments'] = names
    return body


def post(body, key):
    request = urllib.request.Request(
        API_URL,
        data=json.dumps(body).encode('utf-8'),
        method='POST',
        headers={'content-type': 'application/json', 'x-alegria-archiver': key},
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
        return 200 <= response.status < 300


def message_files(list_dir):
    for box in ('new', 'cur'):
        directory = os.path.join(list_dir, box)
        if not os.path.isdir(directory):
            continue
        for name in sorted(os.listdir(directory)):
            path = os.path.join(directory, name)
            if os.path.isfile(path):
                yield path


def archive_file(path, list_dir):
    done = os.path.join(list_dir, 'archived')
    os.makedirs(done, exist_ok=True)
    shutil.move(path, os.path.join(done, os.path.basename(path)))


def attempts_file(list_dir):
    return os.path.join(list_dir, '.attempts.json')


def read_attempts(list_dir):
    try:
        with open(attempts_file(list_dir), encoding='utf-8') as handle:
            return json.load(handle)
    except (FileNotFoundError, ValueError):
        return {}


def write_attempts(list_dir, attempts):
    try:
        with open(attempts_file(list_dir), 'w', encoding='utf-8') as handle:
            json.dump(attempts, handle)
    except OSError as error:
        log(f'impossible d ecrire le compteur de tentatives: {error}')


def quarantine(path, list_dir, attempts, reason):
    failed = os.path.join(list_dir, 'failed')
    os.makedirs(failed, exist_ok=True)
    name = os.path.basename(path)
    shutil.move(path, os.path.join(failed, name))
    attempts.pop(name, None)
    log(f'QUARANTAINE {list_dir}/{name} apres {MAX_ATTEMPTS} tentatives: {reason}')


def record_failure(path, list_dir, attempts, reason):
    name = os.path.basename(path)
    attempts[name] = attempts.get(name, 0) + 1
    if attempts[name] >= MAX_ATTEMPTS:
        quarantine(path, list_dir, attempts, reason)
    else:
        log(f'echec {attempts[name]}/{MAX_ATTEMPTS} pour {list_dir}/{name}: {reason}')
    write_attempts(list_dir, attempts)


def rotate(list_dir):
    """Retire les copies archivees et les quarantaines plus vieilles que leur delai."""
    now = time.time()
    removed = {}
    for subdir, days in (('archived', ARCHIVED_RETENTION_DAYS), ('failed', FAILED_RETENTION_DAYS)):
        directory = os.path.join(list_dir, subdir)
        if not os.path.isdir(directory):
            continue
        cutoff = now - days * 86400
        count = 0
        for name in sorted(os.listdir(directory)):
            path = os.path.join(directory, name)
            try:
                if os.path.isfile(path) and os.path.getmtime(path) < cutoff:
                    os.remove(path)
                    count += 1
            except OSError as error:
                log(f'impossible de retirer {path}: {error}')
        if count:
            removed[subdir] = count
    if removed:
        log('rotation ' + list_dir + ': '
            + ', '.join(f'{count} {subdir}' for subdir, count in sorted(removed.items())))


def pass_once(key):
    prototype = os.path.join(ARCHIVE_ROOT, 'prototype')
    if not os.path.isdir(prototype):
        return 0
    posted = 0
    for list_name in sorted(os.listdir(prototype)):
        list_dir = os.path.join(prototype, list_name)
        if not os.path.isdir(list_dir):
            continue
        attempts = read_attempts(list_dir)
        for path in list(message_files(list_dir)):
            try:
                with open(path, 'rb') as handle:
                    message = email.message_from_binary_file(handle, policy=email.policy.default)
                body = payload(list_name, message)
                if not body['messageId']:
                    # Sans identifiant, l'ingestion ne peut pas etre idempotente : on laisse le
                    # fichier ou il est plutot que de risquer un doublon a chaque passage.
                    continue
                if post(body, key):
                    archive_file(path, list_dir)
                    attempts.pop(os.path.basename(path), None)
                    posted += 1
            except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, OSError) as error:
                record_failure(path, list_dir, attempts, str(error))
            except Exception as error:  # noqa: BLE001 - un message illisible ne bloque pas le lot
                record_failure(path, list_dir, attempts, f'message illisible: {error}')
        write_attempts(list_dir, attempts)
        rotate(list_dir)
    return posted


def main():
    once = '--once' in sys.argv
    key = secret()
    while True:
        try:
            posted = pass_once(key)
            if posted:
                log(f'{posted} message(s) archive(s)')
        except FileNotFoundError as error:
            log(f'secret ou archive introuvable: {error}')
        except Exception as error:  # noqa: BLE001 - la boucle ne doit jamais mourir
            log(f'passage en echec: {error}')
        if once:
            return
        time.sleep(INTERVAL_SECONDS)


if __name__ == '__main__':
    main()
