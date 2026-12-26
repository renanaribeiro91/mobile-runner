import { type CSSProperties } from 'react';
import { OriginIcon } from '../../../../../../shared/icons/components/OriginIcon';
import { shortChannelLabels } from '../../../reading/constants/log-labels.constants';
import { httpParts, occurrences, preview, seconds, time } from '../../../reading/model/log-model';
import type { LogItemProps } from '../types/log-line.types';
import { Highlight } from './Highlight';
import { selectedText } from '../model/selected-text';
import { LevelIcon } from './LevelIcon';
import { LogCells } from './LogCells';
import { StepIcon } from './StepIcon';

/** One line of the list: a step, a console group or an event. */
export function LogItem({ item, needle, net, locked, picked, onOpen, onPick }: LogItemProps) {
  if (item.kind === 'step') {
    const { step } = item;
    return <button type="button" className="log-line log-step" aria-expanded={item.open} disabled={locked} data-state={step.state}
      onClick={() => onOpen(step.key, !item.open)}>
      <time dateTime={step.ts}>{time(step.ts)}</time>
      <StepIcon state={step.state} />
      <span className="log-origin"><OriginIcon origin={step.channel} />{shortChannelLabels[step.channel]}</span>
      <span className="log-step-name">{step.name}</span>
      <span className="log-meta"><span>{item.count} {item.count === 1 ? 'linha' : 'linhas'}</span>{step.seconds !== undefined && <span>{seconds(step.seconds)}</span>}</span>
    </button>;
  }
  if (item.kind === 'group') {
    const { line: head } = item, first = head.members[0];
    return <button type="button" className="log-line log-step log-group" aria-expanded={item.open} disabled={locked} style={{ '--depth': item.depth } as CSSProperties}
      onClick={() => onOpen(item.key, !item.open)}>
      <time dateTime={first.ts}>{time(first.ts)}</time>
      <LevelIcon severity={first.severity} />
      <span className="log-origin"><OriginIcon origin={first.channel} />{shortChannelLabels[first.channel]}</span>
      <span className="log-step-name"><Highlight text={preview(first.message).first} needle={needle} /> <span className="log-count">({item.count})</span></span>
    </button>;
  }
  const { members } = item.line;
  const last = members[members.length - 1];
  const http = httpParts(last);
  return <button type="button" className="log-line" aria-label={http ? `${http.method} ${http.path}${http.query} ${http.status}${last.detail?.viaServiceWorker ? ' via service worker' : ''}` : undefined} aria-pressed={picked} data-selected={picked || undefined} style={item.depth ? { '--depth': item.depth } as CSSProperties : undefined}
    onClick={() => { if (!selectedText()) onPick(item.line); }}>
    <LogCells log={last} needle={needle} net={net} count={occurrences(members)} />
  </button>;
}
