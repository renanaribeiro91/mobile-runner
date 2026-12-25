// @ts-check
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { plainText } from '../../../../shared/text/plain-text.mjs';
import { pathFrom, pathNamed, placeName, stepFrom, withPath } from '../../domain/known-screens/known-screens.mjs';
import { runFlow } from '../session/device-flow.mjs';

/** Why a step of a path that used to work stops: the app is not as it was. A lost cable or a control turned off says nothing about the path. */
const APP_CHANGED = new Set(['NOT_FOUND', 'AMBIGUOUS', 'EXPECT_NOT_MET', 'TIMEOUT']);

/**
 * Repeats and keeps the paths of a project. A path is repeated from where the screen is now, each step is checked as in any set of steps, and one that stops working is marked, so it is learned again instead of trusted.
 * @param {{ store: { read: (project: string) => Promise<any>, update: (project: string, change: (known: any) => any) => Promise<any> }, now?: () => number }} deps
 */
export function createKnownPaths({ store, now = Date.now }) {
  const mark = (/** @type {string} */ project, /** @type {any} */ path, /** @type {boolean} */ changed) => store.update(project, known => ({ ...known, paths: known.paths.map((/** @type {any} */ item) => item.name === path.name ? { ...item, changed } : item) }));

  /** Goes to a place by its saved path. @param {string} project @param {any} control @param {string} name */
  async function goTo(project, control, name) {
    const known = await store.read(project), path = pathNamed(known, name);
    if (!path) throw new RunnerError('PATH_UNKNOWN', { reason: known.paths.length ? `Os caminhos salvos são ${known.paths.map((/** @type {any} */ item) => `"${item.name}"`).join(', ')}.` : 'Este projeto ainda não tem nenhum caminho salvo.' });
    const seen = await control.observe({ format: 'json' });
    const title = placeName(seen.titulo), end = path.steps[path.steps.length - 1].expect;
    if (title && end && plainText(title) === plainText(end) && (!path.from || plainText(path.from) !== plainText(title))) return { ok: true, passos: [], ms: 0, titulo: title, tela: '', caminho: { nome: path.name, chegou: true } };
    const first = stepFrom(path, seen.nodes, title), skipped = first ?? 0;
    const done = await runFlow(control, path.steps.slice(skipped));
    const failed = done.parou?.motivo;
    const lost = !done.ok && first === undefined && done.passos.length <= 1;
    const changed = !done.ok && !lost && APP_CHANGED.has(failed);
    if (changed !== Boolean(path.changed) && (done.ok || changed)) await mark(project, path, changed);
    return { ...done, caminho: { nome: path.name, ...(skipped ? { pulados: skipped } : {}), ...(changed ? { mudou: true } : {}), ...(lost && APP_CHANGED.has(failed) ? { fora: path.from ?? true } : {}) } };
  }

  /** Does the steps and, when all worked, keeps them under the name. What cannot be kept is told; the steps were done all the same. @param {string} project @param {any} control @param {any[]} steps @param {string} name */
  async function learn(project, control, steps, name) {
    const before = await control.observe({ maxNodes: 1 }).catch(() => undefined);
    const done = await runFlow(control, steps);
    if (!done.ok) return { ...done, caminho: { nome: name, salvo: false, motivo: 'Nem todos os passos deram certo.' } };
    try {
      const path = pathFrom({ name, steps, from: placeName(before?.titulo), to: placeName(done.titulo), savedAt: new Date(now()).toISOString() });
      await store.update(project, known => withPath(known, path));
      return { ...done, caminho: { nome: path.name, salvo: true } };
    } catch (error) {
      if (!(error instanceof RunnerError)) throw error;
      return { ...done, caminho: { nome: name, salvo: false, motivo: String(error.details?.reason ?? error.code) } };
    }
  }
  return { goTo, learn };
}
