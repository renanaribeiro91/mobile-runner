// @ts-check
import { ipcError } from '../../ipc/channels/ipc-error.mjs';

/**
 * The calls of the screen the window answers itself, without the core: dialogs, the vault, the connection to Claude and the watch on phones.
 * @param {{ window: () => any, dialog: any, secrets: any, core: ReturnType<typeof import('../../core/core-process.mjs').createCoreProcess>, agents: any, emit: (message: object) => void, relaunch: () => void }} deps
 */
export function createWindowCalls({ window, dialog, secrets, core, agents, emit, relaunch }) {
  const { connections, copiloto, access, devices } = agents;
  /** @type {(() => void) | undefined} */
  let stopAccessWatch;
  /** @type {(() => void) | undefined} */
  let stopDevicesWatch;
  // The CLI's own words travel as the reason; the screen shows them under the message for the code.
  const explained = (/** @type {() => Promise<any>} */ work) => async () => {
    try { return await work(); } catch (/** @type {any} */ error) { throw ipcError(error?.code ?? 'CORE_FAILURE', [], undefined, error?.details?.reason); }
  };
  /** @type {Record<string, (payload: any) => unknown>} */
  const calls = {
    'app.relaunch': () => { relaunch(); return { relaunching: true }; },
    'secrets.status': async payload => ({ keys: await secrets.status(payload.scope) }),
    'files.pick': async payload => {
      const { filePaths } = await dialog.showOpenDialog(window(), payload.extensions ? { properties: ['openFile'], filters: [{ name: payload.extensions.map(extension => `.${extension}`).join(', '), extensions: payload.extensions }] } : { properties: payload.kind === 'directory' ? ['openDirectory'] : ['openFile', 'multiSelections', 'showHiddenFiles'] });
      return { paths: filePaths };
    },
    'session.requestSave': async payload => {
      if (!core.current() || core.leaving()) throw ipcError('CORE_EXITED');
      const { canceled, filePath } = await dialog.showSaveDialog(window(), { defaultPath: `${payload.id}-${payload.part}` });
      if (canceled || !filePath) return { saved: false };
      await core.request('session.requestExport', { sessionId: payload.sessionId, id: payload.id, part: payload.part, path: filePath });
      return { saved: true };
    },
    'agents.status': () => connections.status(),
    'agents.connect': payload => connections.connect(payload.agent),
    'agents.disconnect': payload => connections.disconnect(payload.agent),
    'copiloto.status': () => copiloto.status(),
    'copiloto.install': explained(() => copiloto.install()),
    'copiloto.remove': explained(() => copiloto.remove()),
    'agents.access': () => { if (devices.watching()) void access.refresh(); return access.status(); },
    'agents.grant': payload => access.grant(payload.id),
    'devices.watch': payload => {
      // The screens that list devices are told when a phone is plugged in or out; nothing watches while none is open.
      // The new subscription is made before the old one is let go, so a screen that only changes platform does not stop the watching in between.
      const previous = stopDevicesWatch;
      stopDevicesWatch = payload.on ? devices.subscribe(() => emit({ event: 'devices.changed' }), payload.platforms ?? ['android', 'ios']) : undefined;
      previous?.();
      return { watching: payload.on };
    },
    'agents.watch': payload => {
      // The tab asks to be told while it is on screen; nothing watches the phones otherwise.
      if (payload.on) stopAccessWatch ??= access.subscribe((/** @type {any} */ status) => emit({ event: 'agents.access', payload: status }));
      else { stopAccessWatch?.(); stopAccessWatch = undefined; }
      return { watching: payload.on };
    },
  };
  return {
    /** The vault of the whole Runner, without a scope, is the core's to list. */
    answers: (/** @type {string} */ channel, /** @type {any} */ payload) => Object.hasOwn(calls, channel) && (channel !== 'secrets.status' || Boolean(payload.scope)),
    answer: (/** @type {string} */ channel, /** @type {any} */ payload) => calls[channel](payload),
    /** Written by the core, unknown to the watch: say it to the open Agents screen. */
    evidenceChanged() { if (stopAccessWatch) void access.status().then((/** @type {any} */ status) => emit({ event: 'agents.access', payload: status }), () => {}); },
    stopWatching() { stopAccessWatch?.(); stopAccessWatch = undefined; stopDevicesWatch?.(); stopDevicesWatch = undefined; },
  };
}
