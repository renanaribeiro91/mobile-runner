// How a console value reads, like DevTools shows it: from the protocol's preview, or from the nodes the page serialized.
import { INLINE_CHARS } from '../collector/cdp-collector.constants.mjs';

// An object logged to the console reads like DevTools shows it, from the preview the protocol already sends.
const previewText = preview => {
  const items = (preview.properties ?? []).map(item => preview.subtype === 'array' ? propertyText(item) : `${item.name}: ${propertyText(item)}`);
  if (preview.overflow) items.push('…');
  return preview.subtype === 'array' ? `[${items.join(', ')}]` : `{${items.length ? ` ${items.join(', ')} ` : ''}}`;
};
const propertyText = item => item.valuePreview ? previewText(item.valuePreview) : item.type === 'string' ? JSON.stringify(item.value ?? '') : String(item.value ?? item.type);
// Errors, dates and functions read best as their description; plain objects and arrays as their contents.
export const argumentText = argument => argument?.value !== undefined ? String(argument.value)
  : argument?.preview && [undefined, 'array'].includes(argument.subtype) ? previewText(argument.preview)
  : argument?.description ?? argument?.type ?? '';
const plainKey = key => /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
/** The DevTools-like text of a node: short structures on one line, long ones indented. */
const nodeText = (node, indent = '') => {
  if (node === null || typeof node !== 'object') return typeof node === 'string' ? JSON.stringify(node) : String(node);
  if ('$' in node) return node.$;
  const inner = `${indent}  `;
  const array = '$a' in node;
  const parts = node.p.map(item => array ? nodeText(item, inner) : `${plainKey(item[0])}: ${nodeText(item[1], inner)}`);
  const head = array ? (node.$a === 'Array' ? '' : `${node.$a}(${node.n}) `) : node.$o ? `${node.$o} ` : '';
  const [open, close] = array ? ['[', ']'] : ['{', '}'];
  if (!parts.length) return `${head}${open}${close}`;
  const flat = parts.join(', ');
  return flat.length <= INLINE_CHARS && !flat.includes('\n') ? `${head}${open} ${flat} ${close}` : `${head}${open}\n${parts.map(part => `${inner}${part}`).join(',\n')}\n${indent}${close}`;
};
export const showNode = node => typeof node === 'string' ? node : nodeText(node);
export const argsText = nodes => nodes.map(showNode).join(' ');
