// @ts-check
import { existsSync } from 'node:fs';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { rename } from '../../../../../shared/files/raw-fs.mjs';
import { patchWebServer, relayCode } from '../../../../device-route/infrastructure/ios/wda-relay.mjs';

/** Bumped whenever a patch below or wda-relay.m changes: the patched source and every build made from it carry it, so an old build is never reused. */
export const AGENT_SOURCE_VERSION = 2;

const QUALITY_FLOOR = 'MAX(0.9,';

/**
 * WDA's FBImageProcessor.m sending the live screen at the quality the Runner asks for: as published, every half-size frame is written again at 90% or more,
 * about 300 KB each, and Wi-Fi carries only four or five of those a second.
 * @param {string} text
 */
export function patchFrameQuality(text) {
  if (text.split(QUALITY_FLOOR).length !== 2) throw new RunnerError('WDA_BUILD_FAILED', { reason: 'o WebDriverAgent baixado não tem o ponto onde o Runner ajusta a qualidade da imagem' });
  return text.replace(QUALITY_FLOOR, 'MAX(FBMinCompressionQuality,');
}

/** @type {{ file: string[], patch: (text: string) => string | Promise<string> }[]} */
const PATCHES = [
  { file: ['WebDriverAgentLib', 'Routing', 'FBWebServer.m'], patch: async text => patchWebServer(text, await relayCode()) },
  { file: ['WebDriverAgentLib', 'Utilities', 'FBImageProcessor.m'], patch: patchFrameQuality },
];

/**
 * The WDA project the Runner builds for a physical iPhone: a copy of the pinned source with the Runner's patches, made once per version beside the source
 * (the pinned source itself stays as downloaded). The copy is finished under another name and renamed, so a cut-short copy is never used.
 * @param {string} source the pinned WDA source folder
 */
export async function agentSource(source) {
  const target = `${source}-runner-${AGENT_SOURCE_VERSION}`;
  if (existsSync(path.join(target, 'WebDriverAgent.xcodeproj'))) return target;
  const partial = `${target}.partial-${process.pid}`;
  await rm(partial, { recursive: true, force: true });
  try {
    await cp(source, partial, { recursive: true });
    for (const { file, patch } of PATCHES) {
      const at = path.join(partial, ...file);
      await writeFile(at, await patch(await readFile(at, 'utf8')));
    }
    await rm(target, { recursive: true, force: true });
    await rename(partial, target);
  } finally { await rm(partial, { recursive: true, force: true }); }
  return target;
}
