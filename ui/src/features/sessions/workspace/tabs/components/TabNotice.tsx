import { RotateCw } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/components/icons';
import { errorOf, messageFor } from '../../../../../shared/runner/model/runner-error';
import { inspectorProblemKind } from '../../../../../../../src/contexts/observation/domain/inspector/inspector-text.mjs';
import { INSPECTOR_TABS } from '../../../../../../../src/contexts/observation/domain/inspector/inspector-text.constants.mjs';
import { SessionNotice } from '../../notices/components/SessionNotice';
import type { TabId, TabProblem } from '../types/tab-notice.types';

/** What a failed inspector call means for its own tab: neutral when the page does not offer the reading, a failure otherwise. */
export function problemOf(failure: unknown): TabProblem {
  const { code, reason } = errorOf(failure);
  return { kind: inspectorProblemKind(code), reason: reason ?? messageFor(code) };
}

/** The one message of an inspector tab; it lives inside that tab and never covers the others. An unavailable tab is neutral and has nothing to retry. */
export function TabNotice({ tab, problem, onRetry }: { tab: TabId; problem: TabProblem; onRetry?: () => void }) {
  const names = INSPECTOR_TABS[tab];
  return problem.kind === 'unavailable'
    ? <SessionNotice tone="info" title={names.unavailable} testId={`inspector-notice-${tab}`}>{problem.reason}</SessionNotice>
    : <SessionNotice alert tone="warn" title={names.failed} testId={`inspector-notice-${tab}`}
      action={onRetry && <button type="button" onClick={onRetry}><RotateCw size={iconSize.md} aria-hidden="true" />Tentar de novo</button>}>{problem.reason}</SessionNotice>;
}
