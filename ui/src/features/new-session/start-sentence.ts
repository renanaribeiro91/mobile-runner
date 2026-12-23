import type { Objective } from './session-choice.types';

type Choice = { chosen: boolean; objective: Objective; native: boolean; fromFile: boolean; noDevices: boolean; device?: string; ref: string; linked: number };

/** What pressing the button does, in one sentence, for the choice as it is now. */
export function startSentence({ chosen, objective, native, fromFile, noDevices, device, ref, linked }: Choice): string {
  if (!chosen) return 'Escolha um projeto para começar.';
  const onDevice = device ? `no ${device}` : 'no aparelho';
  const refName = ref || 'a branch escolhida';
  const linkedNote = linked ? ` ${linked === 1 ? 'O projeto ligado inicia junto.' : `Os ${linked} projetos ligados iniciam juntos.`}` : '';
  if (objective === 'dev') return native
    ? `Roda o projeto do seu código e abre o app ${onDevice} com Live Reload: cada alteração salva aparece na hora. O app depende do Runner aberto.${linkedNote}`
    : `Roda o projeto do seu código e abre no navegador com Live Reload: cada alteração salva aparece na hora.${linkedNote}`;
  if (objective === 'branch') return native
    ? `Roda ${refName} ${onDevice}, sem recarga, e abre a sessão com console, rede e tela. O app depende do Runner aberto.${linkedNote}`
    : `Gera o app de ${refName} e abre a sessão no navegador com console, rede e tela.${linkedNote}`;
  if (fromFile) return `Instala o arquivo escolhido ${onDevice}, sem sessão.`;
  if (noDevices) return `Gera o app de ${refName}, sem sessão. Sem aparelho disponível, o Runner não instala.`;
  return `Gera o app de ${refName} e instala ${onDevice}, sem sessão. O app funciona sem o Runner.`;
}
