#!/usr/bin/env python3
"""Prepare le repertoire d'un candidat de la preprod servie.

Le candidat est un projet Compose separe, sur un port de boucle locale libre, qui lit :

- le `runtime.env` partage de la preprod servie, en lecture seule, jamais reecrit ;
- un `mailman.env` propre au candidat, qui porte le bloc ALEGRIA_MAILMAN_* et le mot de
  passe REST du noyau, lu sur l'hote dans /opt/alegria-managed/mailman/core.env.

Le fichier partage n'est donc jamais modifie, ni avant ni apres la validation du candidat :
le retour arriere garde son environnement d'origine, et le candidat porte le sien.

Aucune valeur de secret n'est affichee : le rapport ne liste que les noms de variables.

Usage :
  served_candidate.py render --root DIR --project NOM --image DIGEST --port 18093 \
      --runtime-env FICHIER --mailman-core-env FICHIER --socket-dir REPERTOIRE \
      --release-sha SHA --slot NOM --environment preprod
"""
import argparse
import datetime
import os
import re
import stat
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
TEMPLATE = HERE / 'served_candidate.compose.yml'

IMAGE = re.compile(r'ghcr\.io/manudss/intranet-allegria-2027-preproduction@sha256:[0-9a-f]{64}')
PROJECT = re.compile(r'alegria-served-candidate-[0-9a-f]{8,40}')
ENVIRONMENT = re.compile(r'(preprod|production)')
RELEASE_SHA = re.compile(r'[0-9a-f]{40}')
DEPLOYED_AT = re.compile(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z')
SLOT = re.compile(r'[a-z0-9][a-z0-9-]{0,39}')
UNKNOWN = 'inconnu'
FIRST_PORT = 18093
LAST_PORT = 18099
REST_KEY = 'MAILMAN_REST_PASSWORD'
PASSWORD_VARIABLE = 'ALEGRIA_MAILMAN_CORE_PASSWORD'
# Secret partage entre la pompe d'archives de l'hote et la route d'ingestion de l'intranet.
# Il nait sur l'hote (role de la pompe) et ne traverse jamais GitHub : quand il est absent,
# le bloc ne le porte pas et l'ingestion reste fermee, comme aujourd'hui.
ARCHIVER_SECRET_FILE = '/etc/alegria-archiver/secret'
ARCHIVER_VARIABLE = 'ALEGRIA_MAILMAN_ARCHIVER_SECRET'
PLACEHOLDERS = ('exemple', 'example', 'change', 'motdepasse', 'password', 'remplacer', 'todo', 'xxxx')
CONTRACT = {
    'ALEGRIA_MAILMAN_MODE': 'preproduction',
    'ALEGRIA_MAILMAN_LIST_DOMAIN': 'test.liste.alegria2027.fr',
    'ALEGRIA_MAILMAN_STAGE_INSTANCE': 'recette',
    'ALEGRIA_MAILMAN_CORE_URL': 'http://core:8001/3.1/',
    'ALEGRIA_MAILMAN_CORE_USER': 'mailman-rest',
    'ALEGRIA_MAILMAN_WRITE_ENABLED': 'true',
    'ALEGRIA_MAILMAN_SYNC_ENABLED': 'true',
    'ALEGRIA_MAILMAN_SYNC_INTERVAL_SECONDS': '60',
    # Nom de l'archiveur du noyau, active au niveau du site par le role d'installation :
    # c'est ce nom que la synchronisation pose sur chaque liste.
    'ALEGRIA_MAILMAN_ARCHIVER': 'prototype',
}
PLACEHOLDER = re.compile(r'__[A-Z_]+__')


class Refused(Exception):
    """Refus lisible, rendu tel quel au workflow."""


def need(condition, note):
    if not condition:
        raise Refused(note)


def check_image(image, pattern=None):
    motif = re.compile(pattern) if pattern else IMAGE
    need(motif.fullmatch(image) is not None, 'image non epinglee par digest attendu')
    return image


def check_project(project, pattern=None):
    motif = re.compile(pattern) if pattern else PROJECT
    need(motif.fullmatch(project) is not None, 'nom de projet inattendu')
    return project


def check_port(port, low=FIRST_PORT, high=LAST_PORT):
    need(isinstance(port, int) and low <= port <= high,
         f'port candidat hors de {low}-{high}')
    return port


def check_environment(value):
    need(ENVIRONMENT.fullmatch(value) is not None, 'environnement attendu : preprod ou production')
    return value


def check_release_sha(value):
    """Un sha absent n'est pas devine : le rendu ecrit `inconnu` plutot qu'une valeur fausse."""
    need(value == '' or RELEASE_SHA.fullmatch(value) is not None,
         'sha de release attendu en 40 hexadecimaux')
    return value or UNKNOWN


def check_deployed_at(value):
    need(value == '' or DEPLOYED_AT.fullmatch(value) is not None,
         'date de mise en service attendue en 2026-12-31T09:00:00Z')
    return value or datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def check_slot(value):
    need(SLOT.fullmatch(value) is not None, 'nom de slot inattendu')
    return value


def read_rest_password(path):
    """Mot de passe REST du noyau, lu sur l'hote. Le proprietaire est verifie par l'appelant."""
    path = Path(path)
    need(path.is_file() and not path.is_symlink(), 'core.env absent ou lien symbolique')
    info = path.stat()
    need(stat.S_ISREG(info.st_mode), 'core.env n est pas un fichier regulier')
    need(info.st_nlink == 1, 'core.env a plusieurs liens')
    need(not info.st_mode & 0o077, 'core.env est lisible par un autre compte que root')
    password = ''
    with path.open('r', encoding='utf-8') as stream:
        for line in stream:
            key, sep, value = line.rstrip('\n').partition('=')
            if sep and key == REST_KEY:
                need(not password, 'plusieurs mots de passe REST dans core.env')
                password = value
    need(len(password) >= 16, 'mot de passe REST absent ou trop court sur l hote')
    need(not any(word in password.lower() for word in PLACEHOLDERS),
         'le mot de passe REST ressemble a un exemple')
    return password


def read_archiver_secret(path=ARCHIVER_SECRET_FILE):
    """Secret de la pompe, lu sur l'hote. Absent : None, l'ingestion reste fermee."""
    path = Path(path)
    if not path.exists():
        return None
    need(path.is_file() and not path.is_symlink(), 'secret de la pompe absent ou lien symbolique')
    info = path.stat()
    need(stat.S_ISREG(info.st_mode), 'le secret de la pompe n est pas un fichier regulier')
    need(info.st_nlink == 1, 'le secret de la pompe a plusieurs liens')
    need(not info.st_mode & 0o077, 'le secret de la pompe est lisible par un autre compte que root')
    value = path.read_text(encoding='utf-8').strip()
    need(len(value) >= 32, 'secret de la pompe trop court sur l hote')
    return value


def render_mailman_env(password, archiver_secret=None):
    need(len(password) >= 16, 'mot de passe REST trop court')
    block = {**CONTRACT, PASSWORD_VARIABLE: password}
    if archiver_secret is not None:
        block[ARCHIVER_VARIABLE] = archiver_secret
    return ''.join(f'{key}={block[key]}\n' for key in sorted(block))


def render_compose(template, project, image, port, runtime_env, mailman_env, socket_dir,
                   project_pattern=None, port_range=None, image_pattern=None,
                   environment='preprod', release_sha='', deployed_at='', slot=''):
    low, high = (port_range or (FIRST_PORT, LAST_PORT))
    check_project(project, project_pattern)
    check_image(image, image_pattern)
    check_port(port, low, high)
    values = {
        '__PROJECT__': project,
        '__IMAGE__': image,
        '__PORT__': str(port),
        '__RUNTIME_ENV__': str(runtime_env),
        '__MAILMAN_ENV__': str(mailman_env),
        '__SOCKET_DIR__': str(socket_dir),
        '__ENVIRONMENT__': check_environment(environment),
        '__RELEASE_SHA__': check_release_sha(release_sha),
        '__DEPLOYED_AT__': check_deployed_at(deployed_at),
        '__SLOT__': check_slot(slot or f'preprod-{port}'),
    }
    for placeholder, value in values.items():
        need('\n' not in value and value, f'valeur invalide pour {placeholder}')
        template = template.replace(placeholder, value)
    left = PLACEHOLDER.search(template)
    need(left is None, 'modele incomplet : ' + (left.group(0) if left else ''))
    return template


def write_new(path, text, mode):
    """Ecrit un fichier neuf, jamais par-dessus un existant."""
    path = Path(path)
    need(not path.exists() and not path.is_symlink(), path.name + ' existe deja')
    handle, temporary = tempfile.mkstemp(dir=str(path.parent), prefix='.served-candidate-')
    try:
        with os.fdopen(handle, 'w', encoding='utf-8') as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(temporary, mode)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return path


def prepare(root, project, image, port, runtime_env, mailman_core_env, socket_dir, template=None,
            archiver_secret_file=ARCHIVER_SECRET_FILE, deploy_root=None, with_mailman=True,
            project_pattern=None, port_range=None, image_pattern=None,
            environment='preprod', release_sha='', deployed_at='', slot=''):
    root = Path(root)
    need(root.is_dir() and not root.is_symlink(), 'repertoire du candidat absent')
    need(not root.stat().st_mode & 0o077, 'repertoire du candidat trop ouvert')
    need(Path(runtime_env).is_file(), 'runtime.env partage absent')
    if with_mailman:
        need(mailman_core_env is not None, 'core.env Mailman requis pour le bloc Mailman')
    # Le socket de provisionnement n est exige que si le modele le monte : la production
    # n a pas encore ce repertoire, et son modele ne le reference pas.
    template_path = Path(template) if template else TEMPLATE
    template_text = template_path.read_text(encoding='utf-8')
    if '__SOCKET_DIR__' in template_text:
        need(Path(socket_dir).is_dir(), 'repertoire de socket du broker absent')
    password = read_rest_password(mailman_core_env) if with_mailman else None
    compose_path = root / 'compose.yml'
    mailman_path = root / 'mailman.env'
    # Le rendu peut se faire dans un repertoire temporaire : les fichiers y sont ecrits, mais
    # le chemin du bloc Mailman inscrit dans le compose doit rester celui du slot deploye,
    # sinon le conteneur pointerait vers /tmp au demarrage.
    mailman_env_in_compose = (Path(deploy_root) if deploy_root else root) / 'mailman.env'
    compose = render_compose(template_text, project, image, port, runtime_env,
                             mailman_env_in_compose, socket_dir, project_pattern, port_range,
                             image_pattern, environment, release_sha, deployed_at, slot)
    write_new(compose_path, compose, 0o644)
    if not with_mailman:
        return compose_path, None
    mailman = render_mailman_env(password, read_archiver_secret(archiver_secret_file))
    try:
        write_new(mailman_path, mailman, 0o600)
    except Exception:
        compose_path.unlink(missing_ok=True)
        raise
    return compose_path, mailman_path


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    render = sub.add_parser('render')
    render.add_argument('--root', required=True)
    render.add_argument('--project', required=True)
    render.add_argument('--image', required=True)
    render.add_argument('--port', type=int, required=True)
    render.add_argument('--runtime-env', required=True)
    render.add_argument('--mailman-core-env', default=None)
    render.add_argument('--socket-dir', required=True)
    render.add_argument('--template')
    render.add_argument('--archiver-secret', default=ARCHIVER_SECRET_FILE)
    render.add_argument('--deploy-root', default=None)
    render.add_argument('--no-mailman', action='store_true')
    render.add_argument('--project-pattern', default=None)
    render.add_argument('--port-range', default=None)
    render.add_argument('--image-pattern', default=None)
    render.add_argument('--environment', default='preprod')
    render.add_argument('--release-sha', default='')
    render.add_argument('--deployed-at', default='')
    render.add_argument('--slot', default='')
    arguments = parser.parse_args(argv)
    try:
        compose, mailman = prepare(arguments.root, arguments.project, arguments.image,
                                   arguments.port, arguments.runtime_env, arguments.mailman_core_env,
                                   arguments.socket_dir, arguments.template,
                                   arguments.archiver_secret, arguments.deploy_root,
                                   not arguments.no_mailman,
                                   arguments.project_pattern,
                                   (tuple(int(x) for x in arguments.port_range.split('-'))
                                    if arguments.port_range else None),
                                   arguments.image_pattern,
                                   arguments.environment, arguments.release_sha,
                                   arguments.deployed_at, arguments.slot)
    except Refused as error:
        print('refus : ' + str(error), file=sys.stderr)
        return 2
    print('compose ecrit : ' + str(Path(arguments.root) / 'compose.yml'))
    if mailman is not None:
        print('environnement Mailman ecrit : ' + str(mailman) + ' (0600)')
    print('bloc ALEGRIA_MAILMAN_* complet, mot de passe lu sur l hote, jamais affiche')
    print('runtime.env partage : non modifie')
    return 0


if __name__ == '__main__':
    sys.exit(main())
