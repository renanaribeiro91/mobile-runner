// @ts-check
import { execFile } from '../../../../shared/process/child.mjs';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../../shared/domain/errors.mjs';
import { glidePoints } from '../../domain/device-tree.mjs';
import { dataDir } from '../../../../shared/files/paths.mjs';
import { scratchDirectory } from '../../../../shared/files/owned-paths.mjs';
import { resolveBinary } from '../../../../shared/process/resolve-binary.mjs';
import { ensureHelper, runHelper } from './mirroring-helper.mjs';

const FINGER = { down: 'up', up: 'down', left: 'right', right: 'left' };
const KEYS = { home: 'home', apps: 'apps', enter: 'enter', delete: 'delete', tab: 'tab', esc: 'escape' };
const KEY_REASON = 'No iPhone Mirroring o Runner só aperta início, apps recentes, enter, apagar, tab e esc; voltar e volume não existem.';
const SAME = 'Usa a janela do iPhone Mirroring: ela vem para a frente e o ponteiro do mouse se move um instante; só funciona com o iPhone desbloqueado e a janela visível.';
const LOCKED = /iPhone (?:Locked|Bloqueado)|Unlock (?:your )?iPhone|Desbloqueie o iPhone|iPhone (?:in Use|em Uso)|Unable to connect|N[ãa]o foi poss[ií]vel conectar/i;

/** A Vision box (0 to 1, origin at the bottom left) as pixels of the image (origin at the top left). @param {{ x: number, y: number, w: number, h: number }} box @param {{ width: number, height: number }} image */
export const visionToPixels = (box, image) => ({
  x: Math.round(box.x * image.width), y: Math.round((1 - box.y - box.h) * image.height), w: Math.round(box.w * image.width), h: Math.round(box.h * image.height),
});

/** The size of a PNG, from its header. @param {Buffer} png */
export const pngSize = png => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

/** The text boxes Vision found as unified nodes: pixels of the captured window, `source: 'ocr'`, never passed off as exact. @param {{ width: number, height: number, items: any[] }} read */
export function ocrNodes(read) {
  return read.items.filter(item => String(item.text ?? '').trim()).map(item => ({
    role: 'text', name: String(item.text).trim(), rect: visionToPixels(item, read), source: 'ocr', confidence: Math.round(Number(item.confidence) * 100) / 100, actions: ['tap'],
  }));
}

/**
 * Sees and drives a real iPhone through the iPhone Mirroring window of this Mac, for when the agent on the phone cannot be signed. It reads the screen as text
 * boxes (OCR of a capture of the window) and acts with the mouse and keyboard through `mr-mirror` (public Quartz events). It cannot know roles, states or
 * the tree behind the pixels, so `degraded` says so for every op. `state()` is what the last check found: preparing, ready or blocked (with `reason()`).
 * @param {{ helper?: () => Promise<string>, run?: typeof runHelper, shoot?: (windowId: number, file: string) => Promise<void>, root?: string }} [deps]
 */
export function createMirroring({ helper = () => ensureHelper(), run = runHelper, shoot = defaultShoot, root = dataDir } = {}) {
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

  /** The window to act on, or the reason it is not there. */
  async function window() {
    const state = /** @type {any} */ (await run(await program(), ['state']));
    if (!state.running || !state.window) throw blocked(new RunnerError('MIRRORING_NOT_READY', { reason: !state.running ? 'abra o app iPhone Mirroring e conecte o iPhone' : 'deixe a janela do iPhone Mirroring visível, em uma área de trabalho aberta' }));
    if (!state.screenCapture || !state.accessibility) throw blocked(new RunnerError('MIRRORING_PERMISSION_MISSING', { reason: `falta liberar ${[!state.screenCapture && 'Gravação de Tela', !state.accessibility && 'Acessibilidade'].filter(Boolean).join(' e ')} ao Mobile Runner` }));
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

  const centerOf = (/** @type {any} */ entry) => ({ x: Math.round(entry.rect.x + entry.rect.w / 2), y: Math.round(entry.rect.y + entry.rect.h / 2) });
  async function pointOf(/** @type {any} */ entry, /** @type {any} */ args, /** @type {any} */ map) {
    if (entry) return centerOf(entry);
    if (args.at) return { x: args.at.x, y: args.at.y };
    return { x: Math.round(map.size.width / 2), y: Math.round(map.size.height / 2) };
  }
  /** @param {string[]} args @param {string} [input] */
  const helperRun = async (args, input) => { await run(await program(), args, input === undefined ? {} : { input }); };

  async function gesture(/** @type {any} */ entry, /** @type {any} */ args, /** @type {string} */ finger, /** @type {number} */ ms) {
    const view = await window();
    const map = await toScreen(view);
    const path_ = glidePoints({ size: entry ? { w: entry.rect.w, h: entry.rect.h } : { w: map.size.width, h: map.size.height }, middle: await pointOf(entry, args, map), finger, amount: args.amount, screen: { w: map.size.width, h: map.size.height } });
    const from = map.point({ x: path_.x, y: path_.y }), to = map.point({ x: path_.x2, y: path_.y2 });
    await helperRun(['drag', String(from.x), String(from.y), String(to.x), String(to.y), String(ms)]);
  }

  async function click(/** @type {any} */ entry, /** @type {any} */ args, hold = 0) {
    const view = await window();
    const map = await toScreen(view);
    const at = map.point(await pointOf(entry, args, map));
    await helperRun(['click', String(at.x), String(at.y), String(hold)]);
  }

  const key = async (/** @type {string} */ name) => { await window(); await helperRun(['key', name]); };

  return {
    mode: () => 'mirroring',
    state: () => phase,
    reason: () => why,
    problem: () => whyCode,
    /** Checks the window now (compiles the helper on the first call) so `state()` is true. */
    async probe() { try { await window(); phase = 'ready'; why = ''; whyCode = ''; } catch (error) { if (phase !== 'blocked') blocked(/** @type {RunnerError} */ (error)); } return phase; },
    unsupported: {
      navigate: 'Abrir um endereço não existe pelo iPhone Mirroring; abra o Safari com device_app launch e digite o endereço.',
    },
    degraded: {
      observe: 'Lê o texto da imagem do iPhone (OCR): só caixas de texto, sem papéis, estados nem a árvore do app; sem garantia de ler tudo.',
      tap: SAME, long_press: SAME, scroll: SAME, swipe: SAME, drag: SAME, clear: SAME, press: SAME,
      type: `${SAME} O teclado do Mac envia os caracteres e acento ou símbolo depende do teclado do iPhone: não há garantia de unicode.`,
      screenshot: 'É a imagem da janela do iPhone Mirroring, não a tela inteira do aparelho.',
    },

    async observe(/** @type {any} */ _options = {}) {
      const view = await window();
      return shot(view, async (png, file) => {
        const read = /** @type {any} */ (await run(await program(), ['ocr', file]));
        const nodes = ocrNodes(read);
        if (LOCKED.test(nodes.map(node => node.name).join('\n')) && nodes.length < 12) throw blocked(new RunnerError('MIRRORING_NOT_READY', { reason: 'o iPhone está bloqueado ou em uso: desbloqueie o iPhone e conecte no iPhone Mirroring' }));
        phase = 'ready'; why = '';
        const { width, height } = pngSize(png);
        return { screen: { w: width, h: height, scale: Math.round(width / view.w), orientation: width > height ? 'landscape' : 'portrait' }, nodes };
      });
    },
    tap: (/** @type {any} */ entry, /** @type {any} */ args) => click(entry, args),
    long_press: (/** @type {any} */ entry, /** @type {any} */ args) => click(entry, args, args.durationMs ?? 1000),
    async type(/** @type {any} */ entry, /** @type {any} */ args) {
      if (entry && !entry.state?.focused) await click(entry, args);
      await window();
      await helperRun(['text'], args.text);
    },
    async clear(/** @type {any} */ entry) {
      if (!entry) throw new RunnerError('ARGUMENT_INVALID');
      await click(entry, {});
      await helperRun(['key', 'selectall']); await helperRun(['key', 'delete']);
    },
    async scroll(/** @type {any} */ entry, /** @type {any} */ args) {
      const view = await window();
      const map = await toScreen(view);
      const at = map.point(await pointOf(entry, args, map));
      const span = (entry ? entry.rect.h / map.fy : view.h) * (args.amount ?? 0.5);
      const spanX = (entry ? entry.rect.w / map.fx : view.w) * (args.amount ?? 0.5);
      const [dy, dx] = { down: [-span, 0], up: [span, 0], right: [0, -spanX], left: [0, spanX] }[/** @type {'down' | 'up' | 'left' | 'right'} */ (args.direction)] ?? [0, 0];
      await helperRun(['scroll', String(at.x), String(at.y), String(Math.round(dy)), String(Math.round(dx))]);
    },
    async swipe(/** @type {any} */ entry, /** @type {any} */ args) {
      if (args.to && typeof args.to === 'object') {
        const view = await window();
        const map = await toScreen(view);
        const from = map.point(await pointOf(entry, args, map)), to = map.point(args.to);
        return helperRun(['drag', String(from.x), String(from.y), String(to.x), String(to.y), '250']);
      }
      return gesture(entry, args, args.direction, 250);
    },
    async drag(/** @type {any} */ entry, /** @type {any} */ args) {
      const to = args.toEntry ? centerOf(args.toEntry) : args.to && typeof args.to === 'object' ? args.to : null;
      if (!to) throw new RunnerError('ARGUMENT_INVALID');
      const view = await window();
      const map = await toScreen(view);
      const from = map.point(await pointOf(entry, args, map)), end = map.point(to);
      await helperRun(['drag', String(from.x), String(from.y), String(end.x), String(end.y), String(args.durationMs ?? 800)]);
    },
    async press(/** @type {any} */ _entry, /** @type {any} */ args) {
      const name = /** @type {Record<string, string>} */ (KEYS)[args.key];
      if (!name) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: KEY_REASON });
      await key(name);
    },
    async screenshot() {
      const view = await window();
      const png = await capture(view);
      return png.toString('base64');
    },
  };
}

/** `screencapture -l <window id>` is Apple's own tool for one window (needs the Screen Recording permission); `-o` leaves out the shadow. */
async function defaultShoot(/** @type {number} */ windowId, /** @type {string} */ file) {
  const program = await resolveBinary('screencapture', { extraDirs: ['/usr/sbin'] }).catch(() => { throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'screencapture' }); });
  await new Promise((resolve, reject) => execFile(program, ['-l', String(windowId), '-x', '-o', file], { timeout: 15000 }, error => error ? reject(new RunnerError('MIRRORING_PERMISSION_MISSING', { reason: 'falta liberar Gravação de Tela ao Mobile Runner' })) : resolve(undefined)));
}
