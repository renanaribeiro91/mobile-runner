import { open, close } from '../constants/host-text.constants.ts';

/** Guide text about iPhone and Simulator sits in whole-line <!--mac--> … <!--/mac--> blocks and only shows on a Mac. */
export const forHost = (content: string, isMac: boolean) =>
  content.replace(/^<!--mac-->\n([\s\S]*?)^<!--\/mac-->\n?/gm, isMac ? '$1' : '');

/** Marker faults: inline markers, nesting, a close without an open and an open never closed. */
export function markerProblems(content: string): string[] {
  const problems: string[] = [];
  let openedAt = 0;
  content.split('\n').forEach((line, index) => {
    const at = index + 1;
    if (!line.includes(open) && !line.includes(close)) return;
    if (line === open) { if (openedAt) problems.push(`${at}: marcador aninhado`); else openedAt = at; }
    else if (line === close) { if (openedAt) openedAt = 0; else problems.push(`${at}: fecha sem abrir`); }
    else problems.push(`${at}: marcador fora de uma linha própria`);
  });
  if (openedAt) problems.push(`${openedAt}: marcador sem fechamento`);
  return problems;
}
