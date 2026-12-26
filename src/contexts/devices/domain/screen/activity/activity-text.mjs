// @ts-check
import { DIRECTIONS, KEYS } from '../tree/nodes/tree.constants.mjs';
import { safeUrl } from './safe-url.mjs';

/**
 * The line the timeline shows for an action. Typed text, field values and addresses' parameters never go into it.
 * @param {string} op @param {{ role?: string, name?: string, reencontrado?: string, state?: { dialog?: boolean } }} [target] @param {{ direction?: string, key?: string, url?: string, to?: string, at?: boolean }} [extra]
 */
export function activityText(op, target = {}, extra = {}) {
  return `${actionText(op, target, extra)}${target.reencontrado ? ' (reencontrado na tela atual)' : ''}`;
}

/** @param {string} op @param {any} target @param {any} extra */
function actionText(op, target, extra) {
  const label = target.name ? `"${target.name}"` : target.role ? `o elemento ${target.role}` : extra.at ? 'a tela' : 'o elemento';
  const field = target.name ? `campo ${target.name}` : 'campo';
  const way = extra.direction ? DIRECTIONS[/** @type {keyof typeof DIRECTIONS} */ (extra.direction)] ?? extra.direction : '';
  switch (op) {
    case 'tap': return `Tocou em ${label}${target.state?.dialog && target.role === 'button' ? ' no alerta do sistema' : ''}`;
    case 'long_press': return `Segurou ${label}`;
    case 'type': return `Digitou no ${field}`;
    case 'clear': return `Limpou o ${field}`;
    case 'scroll': return `Rolou para ${way}`;
    case 'swipe': return `Deslizou para ${way}`;
    case 'drag': return `Arrastou ${label}`;
    case 'press': return `Apertou ${KEYS[/** @type {keyof typeof KEYS} */ (extra.key ?? '')] ?? extra.key ?? 'tecla'}`;
    case 'navigate': { const page = extra.url ? safeUrl(extra.url) : null; return page ? `Abriu ${page.path}` : 'Abriu um endereço'; }
    default: return op;
  }
}
