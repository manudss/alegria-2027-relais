#!/bin/sh
# Demarrage du noyau Mailman avec l'archiveur d'exemple active.
#
# L'image regenere /etc/mailman.cfg a chaque demarrage et ne permet pas d'y ajouter une
# section : ce script recopie le fichier genere dans le volume persistant, y ajoute la
# section de l'archiveur, puis demarre le maitre sur cette copie. La variable
# MAILMAN_CONFIG_FILE n'est posee qu'ici, pas dans le Compose : l'entree du conteneur lance
# `mailman aliases` avant ce script, et ce pas a besoin du fichier genere a /etc/mailman.cfg.
#
# L'archiveur « prototype » du noyau ecrit chaque message accepte dans une Maildir par
# liste, sous /opt/mailman/var/archives/prototype : la pompe de l'hote (pump.py) la vide
# vers l'intranet. Rien d'autre ne lit ces fichiers.
set -eu

target=/opt/mailman/var/etc/mailman.cfg
mkdir -p /opt/mailman/var/etc
cp /etc/mailman.cfg "$target"
# Le fichier est recopie a chaque demarrage : la section est toujours reecrite, jamais
# heritee d'un demarrage precedent.
cat >> "$target" <<'CONFIG'

[archiver.prototype]
enable: yes
clobber_date: maybe
clobber_skew: 1d
CONFIG
MAILMAN_CONFIG_FILE="$target"
export MAILMAN_CONFIG_FILE
exec master --force
