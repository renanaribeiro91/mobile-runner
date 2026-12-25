// @ts-check
import { readFile } from 'node:fs/promises';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { START_ANCHOR, CLASS_ANCHOR } from './wda-relay.constants.mjs';

/**
 * WDA's FBWebServer.m with the relay in it: the relay's code right before the class and its start right after the screen stream starts.
 * Fails when the anchors are not there exactly once (a different WDA): a relay that silently is not built would look like a broken network.
 * @param {string} text @param {string} relay
 */
export function patchWebServer(text, relay) {
  const once = (/** @type {string} */ anchor) => text.split(anchor).length === 2;
  if (!once(START_ANCHOR) || !once(CLASS_ANCHOR)) throw new RunnerError('WDA_BUILD_FAILED', { reason: 'o WebDriverAgent baixado não tem o ponto onde o Runner liga o túnel do aparelho' });
  return text.replace(CLASS_ANCHOR, `${relay}\n${CLASS_ANCHOR}`).replace(START_ANCHOR, `${START_ANCHOR}  MRRelayStart();\n`);
}

/** The relay's own code (wda-relay.m). */
export const relayCode = () => readFile(new URL('./wda-relay.m', import.meta.url), 'utf8');
