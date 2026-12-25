import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { CircleX, Loader } from 'lucide-react';
import { bytesText } from '../../../../../../src/shared/domain/values/bytes.mjs';
import { LevelMark, OriginIcon } from '../../../../shared/components/icons';
import { levelLabels, shortChannelLabels, stepLabels } from '../model/log-labels.constants';
import { httpParts, levels, occurrences, preview, seconds, statusTone, time, type Item, type Line, type LogEvent, type Step } from '../model/log-model';

export function Highlight({ text, needle }: { text: string; needle: string }) {
  if (!needle) return <>{text}</>;
  const lower = text.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, from)) {
    parts.push(<Fragment key={at}>{text.slice(from, at)}<mark>{text.slice(at, at + needle.length)}</mark></Fragment>);
    from = at + needle.length;
  }
  return <>{parts}{text.slice(from)}</>;
}
/** A drag that selected text in a line is for copying it: it does not open or close the line. */
const selectedText = () => (getSelection()?.toString() ?? '') !== '';
function LevelIcon({ severity }: { severity: string }) {
  const level = levels.find(([, , members]) => members.includes(severity))?.[0] ?? 'info';
  return <span className="log-level" data-level={level} role="img" aria-label={levelLabels[severity]} title={levelLabels[severity]}><LevelMark level={level} /></span>;
}
export function Cells({ log, needle, net, count = log.count ?? 1 }: { log: LogEvent; needle: string; net: boolean; count?: number }) {
  const http = httpParts(log);
  const text = preview(log.message);
  const failed = log.channel === 'activity' && log.detail?.ok === false;
  return <>
    <time dateTime={log.ts}>{time(log.ts)}</time>
    <LevelIcon severity={log.severity} />
    <span className="log-origin"><OriginIcon origin={log.channel} />{shortChannelLabels[log.channel]}</span>
    {http ? <>
      <b className="log-method col-method">{http.method}</b>
      <span className="log-message"><span className="log-text"><Highlight text={http.path} needle={needle} /><span className="log-query"><Highlight text={http.query} needle={needle} /></span></span>{log.detail?.host && <span className="log-host">{log.detail.host}</span>}{log.detail?.viaServiceWorker && <span className="log-host">via service worker</span>}</span>
      <span className="log-num log-status" data-tone={statusTone(http.status)}>{http.status}</span>
      <span className="log-num col-ms">{http.ms}</span>
      <span className="log-num col-size">{log.detail?.size !== undefined && bytesText(log.detail.size)}</span>
    </> : <>
      {net && <span className="col-method" />}
      <span className={net ? 'log-message log-wide' : 'log-message'}><span className="log-text"><Highlight text={text.first} needle={needle} /></span>{text.more > 0 && <span className="log-more">+{text.more} {text.more === 1 ? 'linha' : 'linhas'}</span>}{log.detail?.serviceWorker && <span className="log-host">service worker</span>}
        {net && count > 1 && <span className="log-count">×{count}</span>}{net && failed && <span className="log-status" data-tone="fail">falhou</span>}</span>
      {!net && (count > 1 || failed) && <span className="log-meta">{count > 1 && <span className="log-count">×{count}</span>}{failed && <span className="log-status" data-tone="fail">falhou</span>}</span>}
    </>}
  </>;
}

function StepIcon({ state }: { state: Step['state'] }) {
  if (state === 'done') return <span className="log-level"><span className="sr-only">{stepLabels[state]}</span></span>;
  const Icon = state === 'failed' ? CircleX : Loader;
  return <span className="log-level" data-level={state === 'failed' ? 'error' : undefined} role="img" aria-label={stepLabels[state]}><Icon size={14} aria-hidden="true" /></span>;
}
type LogItemProps = { item: Item; needle: string; net: boolean; /** Filters keep every group open, so none can be closed. */ locked: boolean; picked: boolean; onOpen: (key: string, open: boolean) => void; onPick: (line: Line) => void };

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
    <Cells log={last} needle={needle} net={net} count={occurrences(members)} />
  </button>;
}
