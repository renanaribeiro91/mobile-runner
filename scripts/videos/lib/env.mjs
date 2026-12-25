import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { androidTool } from '../../../src/contexts/toolchain/infrastructure/android/android-sdk.mjs';

const exec = promisify(execFile);
export const PUBLIC_REPO = 'https://github.com/ionic-team/photo-gallery-capacitor-ng.git';

export class Skip extends Error {}
export const skip = reason => { throw new Skip(reason); };

export const makeTemp = async prefix => realpath(await mkdtemp(path.join(os.tmpdir(), `mr-video-${prefix}-`)));

export async function cloneDemoProject(parent) {
  const dest = path.join(parent, 'photo-gallery-capacitor-ng');
  try { await exec('git', ['clone', '--depth', '1', PUBLIC_REPO, dest], { timeout: 180000 }); }
  catch (error) { skip(`não foi possível clonar o projeto público (rede?): ${String(error.message).split('\n')[0]}`); }
  return dest;
}

const run = async (cmd, args) => { try { return (await exec(cmd, args, { timeout: 15000 })).stdout; } catch { return null; } };
const adbPath = () => androidTool('adb').catch(() => null);
export const adbBinary = async () => { const adb = await adbPath(); if (!adb) skip('adb não encontrado (Android SDK ausente)'); return adb; };

/** Dispositivos Android reais: `adb devices` (estado device). Não simula nada. */
export async function androidDevices() {
  const adb = await adbPath();
  const out = adb && await run(adb, ['devices']);
  if (!out) return { adb: false, devices: [] };
  return { adb: true, devices: out.split('\n').slice(1).map(line => line.trim().split(/\s+/)).filter(([, state]) => state === 'device').map(([id]) => id) };
}
export async function requireAndroid() {
  const { adb, devices } = await androidDevices();
  if (!adb) skip('adb não encontrado (Android SDK ausente)');
  if (!devices.length) skip('nenhum aparelho ou emulador Android conectado (adb devices vazio)');
  return devices;
}
