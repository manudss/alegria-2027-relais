#!/usr/bin/env node
/**
 * Previent le canal #alegria_alerts d une mise a jour de la production.
 *
 * Le message est construit ici, a partir de l environnement du run : version
 * (sha), slot servi, date et heure, resultat, lien du run. Il est poste par le
 * workflow, jamais par un agent : la trace doit venir de GitHub.
 *
 * Sans webhook configure, le script ne poste rien et le dit clairement (code 0) :
 * une release ne doit pas echouer parce que le canal n est pas encore branche.
 * Avec un webhook, un echec d envoi est une vraie erreur (code 1), pour qu on ne
 * croie pas la trace ecrite alors qu elle ne l est pas.
 */

const REQUIRED_FIELDS = ['sha', 'slot', 'outcome', 'runUrl'];

/** Construit le message. Exporte pour etre teste sans reseau. */
export function buildReleaseMessage({ sha, slot, outcome, runUrl, at = new Date(), environment = 'production' }) {
  for (const field of REQUIRED_FIELDS) {
    const value = { sha, slot, outcome, runUrl }[field];
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`champ obligatoire manquant : ${field}`);
    }
  }
  const when = at instanceof Date ? at.toISOString().replace('.000Z', 'Z') : String(at);
  const shortSha = sha.trim().slice(0, 8);
  const lines = [
    `Mise a jour ${environment} : ${outcome.trim()}`,
    `Version ${shortSha} (${sha.trim()}) - slot ${slot.trim()}`,
    `${when} - ${runUrl.trim()}`,
  ];
  return lines.join('\n');
}

async function main() {
  const webhook = (process.env.SLACK_ALEGRIA_ALERTS_WEBHOOK ?? '').trim();
  const message = buildReleaseMessage({
    sha: process.env.RELEASE_SHA ?? '',
    slot: process.env.RELEASE_SLOT ?? '',
    outcome: process.env.RELEASE_OUTCOME ?? '',
    runUrl: process.env.RELEASE_RUN_URL ?? '',
    environment: process.env.RELEASE_ENVIRONMENT ?? 'production',
  });
  if (!webhook) {
    console.log('SLACK_ALEGRIA_ALERTS_WEBHOOK absent : rien n a ete poste.');
    console.log(message);
    return;
  }
  const response = await fetch(webhook, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: message }),
  });
  if (!response.ok) {
    throw new Error(`Slack a refuse le message (${response.status})`);
  }
  console.log('Message poste dans #alegria_alerts.');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
