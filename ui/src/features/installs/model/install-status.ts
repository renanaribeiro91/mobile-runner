import { type InstallOperation } from '../../../../../src/contexts/installs/domain/install-operation.mjs';
import { installLabels } from '../constants/install-labels.constants';

/** What the person sees as the install's state: a finished install that did not stay open says so. */
export const installStatus = (operation: Pick<InstallOperation, 'state' | 'warning' | 'cleanupFailed'>): [string, string | undefined] =>
  operation.state === 'DONE' && (operation.warning || operation.cleanupFailed) ? ['Concluído', 'warn'] : installLabels[operation.state] ?? [operation.state, undefined];
/** The code of the note an install carries: a warning once it ended, the error when it failed. */
export const installNote = (operation: InstallOperation) => operation.state === 'DONE' || operation.state === 'UNKNOWN' ? operation.warning : operation.error;
