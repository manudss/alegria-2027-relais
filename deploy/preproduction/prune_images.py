#!/usr/bin/env python3
"""Liste, et sur demande retire, les images de preproduction qu'aucun conteneur n'utilise.

Le disque de l'hote se remplit vite : chaque candidat est une image de plusieurs gigaoctets,
et une bascule en laisse une de plus. Ce programme ne touche qu'aux images du depot de
preproduction, et jamais a une image qu'un conteneur, meme arrete, reference encore.

Sans `--apply`, il n'ecrit rien : il imprime ce qu'il retirerait. C'est ce que la CI verifie.
"""
import argparse
import json
import re
import subprocess
import sys

# Le depot d'origine et le relais publient chacun dans son paquet : les deux sont entretenus,
# et aucun autre nom n'est touche.
REPOSITORIES = (
    'ghcr.io/manudss/intranet-alegria-2027-preproduction',
    'ghcr.io/manudss/alegria-2027-relais-preproduction',
)
DIGEST = re.compile(r'sha256:[0-9a-f]{64}')


class Refused(Exception):
    """Refus lisible, rendu tel quel a l'operateur."""


def need(condition, note):
    if not condition:
        raise Refused(note)


def docker(*arguments):
    result = subprocess.run(['/usr/bin/docker', *arguments], capture_output=True, text=True)
    need(result.returncode == 0, 'docker ' + ' '.join(arguments) + ' a echoue: ' + result.stderr.strip()[-200:])
    return result.stdout


def images():
    """Images du depot de preproduction presentes sur l'hote, par identifiant."""
    raw = ''.join(
        docker('image', 'ls', '--no-trunc', '--format', '{{json .}}', repository)
        for repository in REPOSITORIES)
    found = {}
    for line in raw.splitlines():
        if not line.strip():
            continue
        entry = json.loads(line)
        if entry.get('Repository') not in REPOSITORIES:
            continue
        identifier = entry.get('ID', '')
        need(re.fullmatch(r'sha256:[0-9a-f]{64}', identifier) is not None,
             'identifiant d image inattendu: ' + identifier)
        found[identifier] = {'id': identifier, 'tag': entry.get('Tag', ''),
                             'size': entry.get('Size', ''), 'created': entry.get('CreatedSince', '')}
    return found


def used_image_ids():
    """Identifiants d'images referencees par un conteneur, meme arrete."""
    raw = docker('ps', '--all', '--no-trunc', '--format', '{{.Image}}')
    identifiers = set()
    for reference in {line.strip() for line in raw.splitlines() if line.strip()}:
        if reference.startswith('sha256:'):
            identifiers.add(reference)
            continue
        try:
            inspected = json.loads(docker('image', 'inspect', reference))
        except Refused:
            # Une reference qui ne resout plus n'est l'image de personne : rien a proteger.
            continue
        for entry in inspected:
            identifiers.add(entry.get('Id', ''))
    return identifiers


def plan():
    present = images()
    protected = used_image_ids()
    removable = [entry for identifier, entry in sorted(present.items()) if identifier not in protected]
    kept = [entry for identifier, entry in sorted(present.items()) if identifier in protected]
    return removable, kept


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true',
                        help='retire reellement les images ; sans cette option, seulement la liste')
    arguments = parser.parse_args(argv)
    try:
        removable, kept = plan()
    except Refused as error:
        print('refus : ' + str(error), file=sys.stderr)
        return 2
    for entry in kept:
        print('garde   ' + entry['id'] + ' ' + entry['tag'] + ' ' + entry['size'])
    for entry in removable:
        print('retirer ' + entry['id'] + ' ' + entry['tag'] + ' ' + entry['size'])
    print('images de preproduction : {} gardees, {} retirables'.format(len(kept), len(removable)))
    if not arguments.apply:
        return 0
    for entry in removable:
        docker('image', 'rm', entry['id'])
        print('retiree ' + entry['id'])
    return 0


if __name__ == '__main__':
    sys.exit(main())
