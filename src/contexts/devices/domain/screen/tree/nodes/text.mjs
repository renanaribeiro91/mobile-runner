// @ts-check
// The short texts that describe a screen tree. Pure: no IO, no clock.
import { LIMITS, WORDS, FLAGS } from './tree.constants.mjs';

const line = (/** @type {any} */ node, /** @type {number} */ depth) => {
  const indent = '  '.repeat(depth);
  if (node.note) return `${indent}${node.note}`;
  const flags = FLAGS.filter(flag => node.state?.[flag] === true);
  const { x, y, w, h } = node.rect;
  // A text or a picture is told by its words: where it is only matters for what can be acted on or holds other things.
  const place = node.actions?.length || !node.name || node.source === 'ocr' || !WORDS.has(node.role) ? ` ${x},${y} ${w}x${h} ${node.source}` : '';
  return `${indent}[${node.ref}] ${node.role}${node.name ? ` "${node.name}"` : ''}${node.value !== undefined ? ` = "${node.value}"` : ''}${place}${flags.length ? ` {${flags.join(' ')}}` : ''}${node.opaque ? ` opaque:${node.opaque}` : ''}`;
};

/**
 * One line per node, indented by level. The hard limit of `LIMITS.chars` cuts whole lines and says so.
 * @param {any[]} nodes @param {string} header
 */
export function compactText(nodes, header) {
  const lines = [];
  let chars = header.length;
  let cut = 0;
  const walk = (/** @type {any[]} */ level, /** @type {number} */ depth) => {
    for (const node of level) {
      const text = line(node, depth);
      if (chars + text.length + 1 > LIMITS.chars) { cut++; } else { chars += text.length + 1; lines.push(text); }
      walk(node.children ?? [], depth + 1);
    }
  };
  walk(nodes, 0);
  return [header, ...lines, ...(cut ? [`… ${cut} linhas cortadas pelo limite de texto (use root ou query)`] : [])].join('\n');
}

/**
 * @param {{ obs: number, platform: string, screen?: { w: number, h: number }, count: number, omitted: number, missing?: { part: string, reason: string }[], rootGone?: boolean }} facts
 */
export const observationHeader = ({ obs, platform, screen, count, omitted, missing = [], rootGone = false }) =>
  [`obs ${obs}`, platform, ...(screen ? [`${screen.w}x${screen.h}`] : []), `${count} nós`, ...(omitted ? [`omitidos ${omitted}`] : []), ...(rootGone ? ['o root pedido não está na tela: a tela inteira'] : []),
    ...(missing.length ? [`sem: ${missing.map(item => `${item.part} (${item.reason})`).join(', ')}`] : [])].join(' · ');
