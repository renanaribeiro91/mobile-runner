import type { Choice } from '../types/start-sentence.types';

/** What the fields of Resumo do not say about pressing the button; empty when they say it all. */
export function startSentence({ chosen, objective, native, fromFile, noDevices, linked }: Choice): string {
  if (!chosen) return 'Escolha um projeto para começar.';
  if (objective === 'install') return !fromFile && noDevices ? 'Sem aparelho disponível: o Runner gera o app, mas não instala.' : '';
  return [native ? 'O app precisa do Runner aberto.' : '', linked ? linked === 1 ? 'O projeto ligado inicia junto.' : `Os ${linked} projetos ligados iniciam juntos.` : ''].filter(Boolean).join(' ');
}
