// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { walkerSource } from './page-walker.mjs';

/** Runs the page walker inside the page, on its window object; a window that changed with the page is found again once. @param {(method: string, params?: object) => Promise<any>} command */
export function createWalkerCall(command) {
  /** @type {string | undefined} */
  let windowId;
  async function callPage(/** @type {object} */ request) {
    for (let attempt = 0; ; attempt++) {
      try {
        windowId ??= (await command('Runtime.evaluate', { expression: 'globalThis', objectGroup: 'mr-control' })).result.objectId;
        let answer = await command('Runtime.callFunctionOn', { objectId: windowId, functionDeclaration: walkerSource, arguments: [{ value: request }], returnByValue: true, awaitPromise: true });
        // WebKit answers callFunctionOn with the promise and says `wasThrown` where Chromium says `exceptionDetails`.
        if (answer.result?.subtype === 'promise') answer = await command('Runtime.awaitPromise', { promiseObjectId: answer.result.objectId, returnByValue: true });
        if (answer.exceptionDetails || answer.wasThrown) throw new RunnerError('WEB_COMMAND_FAILED');
        return answer.result.value;
      } catch (error) {
        windowId = undefined;
        if (attempt || /** @type {any} */ (error)?.code === 'WEB_COMMAND_DENIED') throw error;
      }
    }
  }

  return callPage;
}
