import { errorOf, messageFor } from '../../../../../shared/runner/model/runner-error';
import { inspectorProblemKind } from '../../../../../../../src/contexts/observation/domain/inspector/inspector-text.mjs';
import type { TabProblem } from '../types/tab-notice.types';

/** What a failed inspector call means for its own tab: neutral when the page does not offer the reading, a failure otherwise. */
export function problemOf(failure: unknown): TabProblem {
  const { code, reason } = errorOf(failure);
  return { kind: inspectorProblemKind(code), reason: reason ?? messageFor(code) };
}
