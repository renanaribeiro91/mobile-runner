// @ts-check
import { WHERE } from './apple-account.constants.mjs';

/**
 * Whether this Mac can sign apps for a real iPhone, for Ajustes and for a session alike. Nothing here stops the Simulator, so it is never more than a warning.
 * A project that signs with a team this Mac does not have needs that team's account; one that names none uses the team of the Mac.
 * Only what is certain is a warning: an account whose teams Xcode has not listed yet, or preferences that could not be read, are not a missing account.
 * @param {{ teams: { id: string }[], signedIn: boolean | undefined, projects?: { name: string, teams: string[] }[] }} facts @returns {{ ok: boolean, message: string }}
 */
export function appleAccountVerdict({ teams, signedIn, projects = [] }) {
  if (!teams.length && signedIn !== false) return { ok: true, message: signedIn ? 'Conta Apple encontrada no Xcode.' : '' };
  if (!teams.length) return { ok: false, message: `Nenhuma conta Apple no Xcode deste Mac. Só faz falta para rodar num iPhone de verdade; o Simulador não pede. ${WHERE} (a pessoal serve para testar; a da empresa, para os apps dela).` };
  const known = new Set(teams.map(team => team.id));
  const without = projects.filter(project => project.teams.length && !project.teams.some(id => known.has(id)));
  if (without.length) return { ok: false, message: `${without.map(project => `${project.name} assina com a equipe Apple ${project.teams.join(' ou ')}`).join('; ')}, que não aparece nas contas do Xcode nem nos certificados deste Mac. Para rodar num iPhone de verdade: ${WHERE[0].toLowerCase()}${WHERE.slice(1)} que faz parte dela.` };
  return { ok: true, message: 'Conta Apple pronta no Xcode para rodar num iPhone de verdade.' };
}
