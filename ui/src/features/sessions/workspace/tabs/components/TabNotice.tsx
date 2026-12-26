import { RotateCw } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';
import { INSPECTOR_TABS } from '../../../../../../../src/contexts/observation/domain/inspector/inspector-text.constants.mjs';
import { SessionNotice } from '../../notices/components/SessionNotice';
import type { TabId, TabProblem } from '../types/tab-notice.types';

/** The one message of an inspector tab; it lives inside that tab and never covers the others. An unavailable tab is neutral and has nothing to retry. */
export function TabNotice({ tab, problem, onRetry }: { tab: TabId; problem: TabProblem; onRetry?: () => void }) {
  const names = INSPECTOR_TABS[tab];
  return problem.kind === 'unavailable'
    ? <SessionNotice tone="info" title={names.unavailable} testId={`inspector-notice-${tab}`}>{problem.reason}</SessionNotice>
    : <SessionNotice alert tone="warn" title={names.failed} testId={`inspector-notice-${tab}`}
      action={onRetry && <button type="button" onClick={onRetry}><RotateCw size={iconSize.md} aria-hidden="true" />Tentar de novo</button>}>{problem.reason}</SessionNotice>;
}
