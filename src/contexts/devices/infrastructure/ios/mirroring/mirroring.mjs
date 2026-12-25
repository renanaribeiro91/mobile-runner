// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { centerOf, glidePoints } from '../../../domain/screen/device-tree.mjs';
import { createMirroringWindow, pngSize } from './mirroring-window.mjs';

const KEYS = { home: 'home', apps: 'apps', enter: 'enter', delete: 'delete', tab: 'tab', esc: 'escape' };
const KEY_REASON = 'No iPhone Mirroring o Runner só aperta início, apps recentes, enter, apagar, tab e esc; voltar e volume não existem.';
const SAME = 'Usa a janela do iPhone Mirroring: ela vem para a frente e o ponteiro do mouse se move um instante; só funciona com o iPhone bloqueado e por perto e com a janela visível.';
const LOCKED = /iPhone (?:Locked|Bloqueado)|Unlock (?:your )?iPhone|Desbloqueie o iPhone|iPhone (?:in Use|em Uso)|Unable to connect|N[ãa]o foi poss[ií]vel conectar/i;

/** A Vision box (0 to 1, origin at the bottom left) as pixels of the image (origin at the top left). @param {{ x: number, y: number, w: number, h: number }} box @param {{ width: number, height: number }} image */
export const visionToPixels = (box, image) => ({
  x: Math.round(box.x * image.width), y: Math.round((1 - box.y - box.h) * image.height), w: Math.round(box.w * image.width), h: Math.round(box.h * image.height),
});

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
 * @param {import('./mirroring-window.mjs').MirroringDeps} [deps]
 */
export function createMirroring(deps = {}) {
  const screen = createMirroringWindow(deps);
  const { window, shot, capture, toScreen, tell: helperRun } = screen;

  async function pointOf(/** @type {any} */ entry, /** @type {any} */ args, /** @type {any} */ map) {
    if (entry) return centerOf(entry);
    if (args.at) return { x: args.at.x, y: args.at.y };
    return { x: Math.round(map.size.width / 2), y: Math.round(map.size.height / 2) };
  }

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
    state: screen.state,
    reason: screen.reason,
    problem: screen.problem,
    /** Checks the window now (compiles the helper on the first call) so `state()` is true. */
    async probe() { try { await window(); screen.ready(); } catch (error) { if (screen.state() !== 'blocked') screen.blocked(/** @type {RunnerError} */ (error)); } return screen.state(); },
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
        const read = await screen.ask(['ocr', file]);
        const nodes = ocrNodes(read);
        if (LOCKED.test(nodes.map(node => node.name).join('\n')) && nodes.length < 12) throw screen.blocked(new RunnerError('MIRRORING_NOT_READY', { reason: 'o iPhone Mirroring não está mostrando a tela: deixe o iPhone por perto e com a tela bloqueada, e siga o que a janela dele pedir no Mac' }));
        screen.ready();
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
      const view = await window({ see: true });
      const png = await capture(view);
      return png.toString('base64');
    },
  };
}
