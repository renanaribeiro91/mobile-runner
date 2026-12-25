import { useEffect, useState, type ReactNode } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { iconSize } from '../../../../shared/components/icons';
import { EnvironmentPanel } from '../../environment/components/EnvironmentPanel';
import { Inspector } from '../../inspector/components/Inspector';
import { PerformancePanel } from '../../inspector/components/PerformancePanel';
import { observeTabs, type Observe } from '../model/session-observe.constants';
import type { Session } from '../../shared/model/session.types';

type Props = { session: Session; running: boolean; active: boolean; observe: Observe; onObserve: (tab: Observe) => void; /** The logs. */ children: ReactNode };

/** What to watch in the open session. The logs keep one place whether it runs or has ended: they never reload, and the filters and the search stay, when it stops. */
export function ObserveTabs({ session, running, active, observe, onObserve, children }: Props) {
  const [inspectorOpened, setInspectorOpened] = useState('');
  useEffect(() => { if (observe === 'inspector') setInspectorOpened(session.id); }, [observe, session.id]);
  return <Tabs.Root className="session-observe" data-single={!running || undefined} value={observe} onValueChange={value => onObserve(value as Observe)}>
    {running && <Tabs.List className="tabs session-tabs" aria-label="O que observar na sessão">{observeTabs.map(([id, text, Icon]) =>
      <Tabs.Trigger key={id} value={id}><Icon size={iconSize.md} aria-hidden="true" />{text}</Tabs.Trigger>)}</Tabs.List>}
    <Tabs.Content value="logs" forceMount hidden={running && observe !== 'logs'}>{children}</Tabs.Content>
    {running && <>
      {/* Once opened it stays: coming back does not reload the DevTools frontend or lose the selected element. */}
      <Tabs.Content value="inspector" forceMount hidden={observe !== 'inspector'}>{inspectorOpened === session.id && <Inspector key={`inspector-${session.id}`} sessionId={session.id} platform={session.platform} live={running} active={observe === 'inspector' && active} />}</Tabs.Content>
      <Tabs.Content value="environment">{observe === 'environment' && <EnvironmentPanel key={`environment-${session.id}`} sessionId={session.id} platform={session.platform as 'web' | 'android' | 'ios'} screenOf={session.platform === 'web' ? session.repositoryId : undefined} />}</Tabs.Content>
      <Tabs.Content value="performance">{observe === 'performance' && <PerformancePanel key={`performance-${session.id}`} sessionId={session.id} live={running && active} />}</Tabs.Content>
    </>}
  </Tabs.Root>;
}
