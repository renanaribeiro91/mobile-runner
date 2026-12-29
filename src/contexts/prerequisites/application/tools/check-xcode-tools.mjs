// @ts-check
import { errorMessages } from '../../../../shared/domain/errors/error-messages.mjs';
import { iosRuntimeOnDisk } from '../../../toolchain/infrastructure/apple/simulator-runtime.mjs';

/** @typedef {{ id: string, status: string, code?: string, message: string, fix?: object }} Item */
const here = (/** @type {Item} */ { id, fix }, /** @type {string} */ message) => ({ id, status: 'ok', message, fix });

const nothing = { darwin: '', win32: '', linux: '' };
const afterXcode = (/** @type {Item} */ item) => ({ ...item, status: 'warn', code: 'AFTER_XCODE', message: 'Vem depois do Xcode: conclua a linha do Xcode primeiro.', fix: nothing });
const waitsTerms = (/** @type {Item} */ xcode) => xcode.code === 'XCODE_LICENSE_REQUIRED';

/** With Xcode's terms pending macOS refuses git and the compiler to CocoaPods too: its failure says nothing about it, and one that is not here cannot be installed yet. @param {Item} item @param {Item} xcode */
export const cocoapodsAnswer = (item, xcode) => !waitsTerms(xcode) || item.status === 'ok' ? item : item.code === 'TOOL_BROKEN' ? here(item, 'CocoaPods instalado.') : afterXcode(item);

/** Apple's own Git also refuses to run until Xcode's terms are accepted: what solves it is accepting them, not installing Git. @param {Item} item @param {Item} xcode */
export const gitAnswer = (item, xcode) => waitsTerms(xcode) && item.status !== 'ok' ? { ...item, code: 'XCODE_LICENSE_REQUIRED', message: 'O Git deste Mac é o da Apple e só funciona depois de aceitar os termos do Xcode.' } : item;

/** The simulator is asked through Xcode: while Xcode cannot answer, what is on the disk says whether it is here, and one that is not comes after Xcode. With Xcode ready, one that fails waits for its first opening. @param {Item} item @param {Item} xcode */
export async function simulatorItem(item, xcode, onDisk = iosRuntimeOnDisk) {
  if (item.status === 'ok' || item.code === 'NO_IOS_RUNTIME') return item;
  if (xcode.status !== 'missing') return { ...item, code: 'NATIVE_XCODE_FIRST_LAUNCH', message: errorMessages.NATIVE_XCODE_FIRST_LAUNCH };
  if (await onDisk()) return here(item, 'Simulador do iPhone instalado.');
  return afterXcode(item);
}
