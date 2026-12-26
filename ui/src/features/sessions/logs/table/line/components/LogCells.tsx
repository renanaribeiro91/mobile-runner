import { bytesText } from '../../../../../../../../src/shared/domain/values/size/bytes.mjs';
import { OriginIcon } from '../../../../../../shared/icons/components/OriginIcon';
import { shortChannelLabels } from '../../../reading/constants/log-labels.constants';
import { httpParts, preview, statusTone, time } from '../../../reading/model/log-model';
import type { LogEvent } from '../../../reading/types/log-model.types';
import { Highlight } from './Highlight';
import { LevelIcon } from './LevelIcon';

export function LogCells({ log, needle, net, count = log.count ?? 1 }: { log: LogEvent; needle: string; net: boolean; count?: number }) {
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
