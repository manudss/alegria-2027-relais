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

const REQUIRED_FIELDS = ['sha', 'outcome', 'runUrl'];

/**
 * Construit le message. Exporte pour etre teste sans reseau.
 *
 * Le numero de version et le slot sont facultatifs : le numero n existe pas pour une
 * image construite avant son estampille, et une publication ne connait pas encore le
 * slot qui servira. Ce qui reste obligatoire, c est ce sans quoi la trace ne veut rien
 * dire : le sha, le resultat et le lien du run.
 */
export function buildReleaseMessage({ sha, slot, number, outcome, runUrl, at = new Date(), environment = 'production' }) {
  for (const field of REQUIRED_FIELDS) {
    const value = { sha, outcome, runUrl }[field];
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`champ obligatoire manquant : ${field}`);
    }
  }
  const when = at instanceof Date ? at.toISOString().replace('.000Z', 'Z') : String(at);
  const shortSha = sha.trim().slice(0, 8);
  const counted = typeof number === 'string' ? number.trim() : String(number ?? '').trim();
  const version = counted ? `${counted} · ${shortSha}` : shortSha;
  const served = typeof slot === 'string' && slot.trim() ? ` - slot ${slot.trim()}` : '';
  const lines = [
    `Mise a jour ${environment} : ${outcome.trim()}`,
    `Version ${version} (${sha.trim()})${served}`,
    `${when} - ${runUrl.trim()}`,
  ];
  return lines.join('\n');
}

async function main() {
  const webhook = (process.env.SLACK_ALEGRIA_ALERTS_WEBHOOK ?? '').trim();
  const message = buildReleaseMessage({
    sha: process.env.RELEASE_SHA ?? '',
    slot: process.env.RELEASE_SLOT ?? '',
    number: process.env.RELEASE_NUMBER ?? '',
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
