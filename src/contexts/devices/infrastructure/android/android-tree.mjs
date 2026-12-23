// @ts-check
import { RunnerError } from '../../../../shared/domain/errors.mjs';
import { keyboardNode, parseUiDump } from '../../domain/ui-dump.mjs';

const DUMP_TIMEOUT_MS = 20000;
const DUMP_TARGETS = ['/dev/tty', '/dev/stdout'];
const RETRY_AFTER_IDLE_MS = 5000;
const FACTS_MS = 300;
const REASONS = {
  IDLE: 'a tela nunca fica parada (animação ou vídeo) e o Android não entrega a árvore assim',
  NO_ROOT: 'o Android não entregou a árvore agora (tela em transição)',
  EMPTY: 'o aparelho devolveu uma resposta vazia no lugar da árvore',
  UNREACHABLE: 'o aparelho não respondeu ao pedido da árvore',
};
/** A failed reading is worth waking the screen only when the device did not answer or answered nothing. */
const WAKES = new Set([REASONS.UNREACHABLE, REASONS.EMPTY]);
const SYSTEM_DIALOG = /mCurrentFocus=Window\{\S+ \S+ (?:android|com\.(?:google\.)?android\.(?:permissioncontroller|packageinstaller|systemui)|com\.google\.android\.gms)\//;

/** The tree could not be read, and why. */
export const treeUnavailable = (/** @type {string} */ reason) => new RunnerError('NATIVE_TREE_UNAVAILABLE', { reason });

/**
 * What an Android screen holds, read through adb: the tree of `uiautomator dump`, the keyboard, a system dialog in front and the size.
 * @param {{ adb: (args: string[], timeoutMs?: number) => Promise<string>, now: () => number, note?: (text: string, severity?: string) => void }} deps
 */
export function createAndroidTree({ adb, now, note }) {
  /** @type {{ w: number, h: number } | undefined} */
  let lastScreen;
  let blockedUntil = 0;
  let blockedBy = '';
  /** @type {{ at: number, text: Promise<string> } | undefined} */
  let facts;
  /** The keyboard window and the window in focus come from one adb call, shared by the readings made within a moment (a gesture ends the sharing). */
  const windowFacts = () => {
    if (!facts || now() - facts.at > FACTS_MS) facts = { at: now(), text: adb(['shell', "dumpsys window | grep -E 'type=ime|mCurrentFocus'"], 5000) };
    return facts.text;
  };

  /** A screen that is off is woken; one still behind a lock the person must open is reported. Whether anything changed says if the failed reading is worth repeating. */
  async function wake() {
    const power = await adb(['shell', 'dumpsys', 'power']).catch(() => '');
    const asleep = /mWakefulness=(Asleep|Dozing)/.test(power);
    if (asleep) await adb(['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']).catch(() => {});
    const covered = async () => /\b(?:mShowingLockscreen|mDreamingLockscreen|isKeyguardShowing|isStatusBarKeyguard)=true\b/.test(await adb(['shell', 'dumpsys', 'window']).catch(() => ''));
    if (!await covered()) return asleep;
    await adb(['shell', 'wm', 'dismiss-keyguard']).catch(() => {});
    if (await covered()) { note?.('O aparelho está bloqueado: desbloqueie para o agente continuar', 'warn'); throw new RunnerError('DEVICE_LOCKED'); }
    note?.('Desbloqueou o aparelho');
    return true;
  }

  async function dump() {
    try { return await read(); }
    catch (error) {
      if (!WAKES.has(error?.details?.reason) || !await wake()) throw error;
      return read();
    }
  }

  async function read() {
    if (now() < blockedUntil) throw treeUnavailable(blockedBy);
    let parsed;
    for (const target of DUMP_TARGETS) {
      let output;
      try { output = await adb(['exec-out', 'uiautomator', 'dump', target], DUMP_TIMEOUT_MS); }
      catch { throw treeUnavailable(REASONS.UNREACHABLE); }
      parsed = parseUiDump(output);
      if (parsed.error !== 'EMPTY') break;
    }
    if (parsed?.error || !parsed?.nodes?.length) {
      const reason = REASONS[/** @type {keyof typeof REASONS} */ (parsed?.error ?? 'EMPTY')];
      if (parsed?.error === 'IDLE') { blockedUntil = now() + RETRY_AFTER_IDLE_MS; blockedBy = reason; }
      throw treeUnavailable(reason);
    }
    if (parsed.screen) lastScreen = parsed.screen;
    return parsed;
  }

  /** The keyboard's place while it is on screen: one adb call, never a failure of the observation. */
  async function keyboardOnScreen() {
    try { return keyboardNode(await windowFacts()); } catch { return undefined; }
  }

  /** Whether a system dialog (permissions, installer, system UI, "app not responding") has the focus: the app's cached screen is not what is in front. */
  async function systemDialogInFront() {
    return SYSTEM_DIALOG.test(await windowFacts());
  }

  async function screenSize() {
    if (lastScreen) return lastScreen;
    const sizes = [...(await adb(['shell', 'wm', 'size'])).matchAll(/(Physical|Override) size:\s*(\d+)x(\d+)/g)];
    const size = sizes.find(item => item[1] === 'Override') ?? sizes[0];
    if (!size) throw treeUnavailable(REASONS.UNREACHABLE);
    lastScreen = { w: Number(size[2]), h: Number(size[3]) };
    return lastScreen;
  }

  return { dump, keyboardOnScreen, systemDialogInFront, screenSize, /** After a gesture the windows are asked again. */ forgetWindows() { facts = undefined; } };
}
