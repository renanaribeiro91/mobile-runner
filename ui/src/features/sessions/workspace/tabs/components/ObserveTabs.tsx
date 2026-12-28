import { useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';
import { EnvironmentPanel } from '../../../environment/panel/components/EnvironmentPanel';
import { Inspector } from '../../../inspector/frame/components/Inspector';
import { PerformancePanel } from '../../../inspector/performance/components/PerformancePanel';
import { UsagePanel } from '../../../usage/components/UsagePanel';
import { observeTabs, usageTab, type Observe } from '../constants/session-observe.constants';
import type { Props } from '../types/observe-tabs.types';

/** What to watch in the open session. The logs keep one place whether it runs or has ended: they never reload, and the filters and the search stay, when it stops. */
export function ObserveTabs({ session, running, active, observe, onObserve, usage, children }: Props) {
  const [inspectorOpened, setInspectorOpened] = useState('');
  if (observe === 'inspector' && inspectorOpened !== session.id) setInspectorOpened(session.id);
  const tabs = [...(running ? observeTabs : observeTabs.slice(0, 1)), ...(usage ? [usageTab] : [])];
  return <Tabs.Root className="session-observe" data-single={tabs.length === 1 || undefined} value={observe} onValueChange={value => onObserve(value as Observe)}>
    {tabs.length > 1 && <Tabs.List className="tabs session-tabs" aria-label="O que observar na sessão">{tabs.map(([id, text, Icon]) =>
      <Tabs.Trigger key={id} value={id}><Icon size={iconSize.md} aria-hidden="true" />{text}</Tabs.Trigger>)}</Tabs.List>}
    <Tabs.Content value="logs" forceMount hidden={observe !== 'logs'}>{children}</Tabs.Content>
    {usage && <Tabs.Content value="usage"><UsagePanel usage={usage} /></Tabs.Content>}
    {running && <>
      {/* Once opened it stays: coming back does not reload the DevTools frontend or lose the selected element. */}
      <Tabs.Content value="inspector" forceMount hidden={observe !== 'inspector'}>{inspectorOpened === session.id && <Inspector key={`inspector-${session.id}`} sessionId={session.id} platform={session.platform} live={running} active={observe === 'inspector' && active} />}</Tabs.Content>
      <Tabs.Content value="environment">{observe === 'environment' && <EnvironmentPanel key={`environment-${session.id}`} sessionId={session.id} platform={session.platform as 'web' | 'android' | 'ios'} screenOf={session.platform === 'web' ? session.repositoryId : undefined} />}</Tabs.Content>
      <Tabs.Content value="performance">{observe === 'performance' && <PerformancePanel key={`performance-${session.id}`} sessionId={session.id} live={running && active} />}</Tabs.Content>
    </>}
  </Tabs.Root>;
}
