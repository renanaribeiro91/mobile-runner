// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { createMirroringGestures } from './mirroring-gestures.mjs';
import { createMirroringWindow, pngSize } from './mirroring-window.mjs';
import { KEYS, KEY_REASON, SAME, LOCKED } from './mirroring.constants.mjs';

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
  const { window, shot, capture, tell: helperRun } = screen;

  const { click, scroll, swipe, drag } = createMirroringGestures(screen);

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
    scroll,
    swipe,
    drag,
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
