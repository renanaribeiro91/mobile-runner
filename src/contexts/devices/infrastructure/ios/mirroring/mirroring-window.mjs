// @ts-check
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { scratchDirectory } from '../../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { execFile } from '../../../../../shared/process/execution/child/child.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { ensureHelper, runHelper } from './mirroring-helper.mjs';

/** The size of a PNG, from its header. @param {Buffer} png */
export const pngSize = png => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

/** `screencapture -l <window id>` is Apple's own tool for one window (needs the Screen Recording permission); `-o` leaves out the shadow. */
async function defaultShoot(/** @type {number} */ windowId, /** @type {string} */ file) {
  const program = await resolveBinary('screencapture', { extraDirs: ['/usr/sbin'] }).catch(() => { throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'screencapture' }); });
  await new Promise((resolve, reject) => execFile(program, ['-l', String(windowId), '-x', '-o', file], { timeout: 15000 }, error => error ? reject(new RunnerError('MIRRORING_PERMISSION_MISSING', { reason: 'falta liberar Gravação de Tela ao Mobile Runner' })) : resolve(undefined)));
}

/** @typedef {{ helper?: () => Promise<string>, run?: typeof runHelper, shoot?: (windowId: number, file: string) => Promise<void>, root?: string }} MirroringDeps */

/** The iPhone Mirroring window of this Mac: whether it can be used, its picture and how a pixel of the picture maps to the Mac's screen. @param {MirroringDeps} deps */
export function createMirroringWindow({ helper = () => ensureHelper(), run = runHelper, shoot = defaultShoot, root = dataDir }) {
  /** @type {Promise<string> | undefined} */
  let binary;
  /** @type {'preparing' | 'ready' | 'blocked'} */
  let phase = 'preparing';
  let why = '';
  let whyCode = '';
  /** @type {{ width: number, height: number, windowW: number, windowH: number } | undefined} */
  let sizes;
  const program = () => (binary ??= helper().catch(error => { binary = undefined; throw error; }));
  const blocked = (/** @type {RunnerError} */ error) => { phase = 'blocked'; why = String(error.details?.reason ?? error.code); whyCode = error.code; return error; };

  /** The window to act on, or the reason it is not there; only seeing it (`see`) asks for less. */
  async function window({ see = false } = {}) {
    const state = /** @type {any} */ (await run(await program(), ['state']));
    if (!state.running || !state.window) throw blocked(new RunnerError('MIRRORING_NOT_READY', { reason: !state.running ? 'abra no Mac o app Espelhamento do iPhone (iPhone Mirroring) e deixe o iPhone por perto e com a tela bloqueada; esse app da Apple só funciona assim e para quando você desbloqueia o iPhone' : 'deixe a janela do iPhone Mirroring visível, em uma área de trabalho aberta' }));
    const accessible = see || state.accessibility;
    if (!state.screenCapture || !accessible) throw blocked(new RunnerError('MIRRORING_PERMISSION_MISSING', { reason: `falta liberar ${[!state.screenCapture && 'Gravação de Tela', !accessible && 'Acessibilidade'].filter(Boolean).join(' e ')} ao Mobile Runner` }));
    return state.window;
  }

  /** Shoots the window into a scratch folder under `dataDir`, runs `use(png, file)` and removes the folder. */
  async function shot(/** @type {any} */ view, /** @type {(png: Buffer, file: string) => any} */ use) {
    const directory = await scratchDirectory(root, 'mirror-');
    try {
      const file = path.join(directory, 'window.png');
      await shoot(view.windowId, file);
      const png = await readFile(file);
      sizes = { ...pngSize(png), windowW: view.w, windowH: view.h };
      return await use(png, file);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
  const capture = (/** @type {any} */ view) => shot(view, png => png);

  /** Pixels of the capture to a point of the Mac's screen, with the window where it is now. */
  async function toScreen(/** @type {any} */ view) {
    if (!sizes || sizes.windowW !== view.w || sizes.windowH !== view.h) await capture(view);
    const size = /** @type {NonNullable<typeof sizes>} */ (sizes);
    const fx = size.width / view.w, fy = size.height / view.h;
    return { point: (/** @type {{ x: number, y: number }} */ p) => ({ x: Math.round((view.x + p.x / fx) * 10) / 10, y: Math.round((view.y + p.y / fy) * 10) / 10 }), size, fx, fy };
  }
  /** @param {string[]} args @param {string} [input] */
  const tell = async (args, input) => { await run(await program(), args, input === undefined ? {} : { input }); };

  return {
    state: () => phase, reason: () => why, problem: () => whyCode, blocked, window, shot, capture, toScreen, tell,
    ask: async (/** @type {string[]} */ args) => /** @type {any} */ (await run(await program(), args)),
    ready() { phase = 'ready'; why = ''; whyCode = ''; },
  };
}
