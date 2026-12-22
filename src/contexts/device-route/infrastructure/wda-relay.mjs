// @ts-check
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { rename } from '../../../shared/files/raw-fs.mjs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { RunnerError } from '../../../shared/domain/errors.mjs';

/** Bumped whenever wda-relay.m changes: the patched source and every build made from it carry it, so an old build is never reused. */
export const RELAY_VERSION = 1;
/** The port the relay listens on in the phone (beside WDA's 8100 and its screen's 9100). */
export const RELAY_DEVICE_PORT = 8102;

const START_ANCHOR = '  [self initScreenshotsBroadcaster];\n';
const CLASS_ANCHOR = '@implementation FBWebServer\n';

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

/**
 * The WDA project the Runner builds: a copy of the pinned source with the relay (wda-relay.m) in it, made once per relay version beside the source
 * (the pinned source itself stays as downloaded). The copy is finished under another name and renamed, so a cut-short copy is never used.
 * @param {string} source the pinned WDA source folder
 */
export async function relaySource(source, { relayFile = new URL('./wda-relay.m', import.meta.url) } = {}) {
  const target = `${source}-relay-${RELAY_VERSION}`;
  if (existsSync(path.join(target, 'WebDriverAgent.xcodeproj'))) return target;
  const partial = `${target}.partial-${process.pid}`;
  await rm(partial, { recursive: true, force: true });
  try {
    await cp(source, partial, { recursive: true });
    const file = path.join(partial, 'WebDriverAgentLib', 'Routing', 'FBWebServer.m');
    await writeFile(file, patchWebServer(await readFile(file, 'utf8'), await readFile(relayFile, 'utf8')));
    await rm(target, { recursive: true, force: true });
    await rename(partial, target);
  } finally { await rm(partial, { recursive: true, force: true }); }
  return target;
}
