import { Braces, Copy, FileDown, FileUp, Link, Terminal } from 'lucide-react';
import { hostIsWindows } from '../../../../../shared/platforms/model/platform-labels';
import type { CopyAction } from '../../values/copy/types/copy-actions.types';
import { curlCommand, curlWindows, fetchCode } from '../../request/curl/model/curl';
import { plain, time } from '../../reading/model/log-model';
import type { LogEvent } from '../../reading/types/log-model.types';
import { requestAsText, requestCopyText, responseCopyText } from '../../request/detail/model/request-text';
import type { Detail } from '../../request/detail/types/request-detail.types';
import { argsAsJson, detailAsText } from '../../../../../../../src/contexts/observation/domain/report/session/session-report.mjs';
import { textArgs } from '../../values/tree/model/value-node';

function line(log: LogEvent) {
  const origin = detailAsText(log.detail);
  return `${time(log.ts)} [${log.channel}/${log.severity}] ${log.code ? `${log.code}: ` : ''}${plain(log.message)}${origin ? `\n${origin}` : ''}`;
}

const lineText = (log: LogEvent) => `${line(log)}${log.detail?.args ? `\n${argsAsJson(log.detail.args)}` : ''}`;
/** The buttons at the end of the detail: a request lists every form in one "Copiar" menu (cURL in the form of this computer's shell); an event as its message, with its stack, as the object and as all of it. */
export function copyActionsOf(members: LogEvent[], loaded: Detail | null): { actions: CopyAction[]; menu?: CopyAction[] } {
  const first = members[0];
  const all: CopyAction = { id: 'line', label: 'Copiar tudo', Icon: Copy, text: () => members.map(lineText).join('\n') + (first.channel === 'http' && loaded ? `\n${requestAsText(loaded)}` : '') };
  if (first.channel === 'http' && first.id) {
    const detail = loaded;
    const of = (build: (value: Detail) => string | null) => detail ? () => build(detail) : null;
    return { actions: [],
      menu: [{ id: 'curl', label: 'Copiar cURL', Icon: Terminal, text: of(hostIsWindows ? curlWindows : curlCommand) }, { id: 'fetch', label: 'Copiar como fetch', Icon: Braces, text: of(fetchCode) },
        { id: 'url', label: 'Copiar URL', Icon: Link, text: detail?.url ?? null }, { id: 'response', label: 'Copiar resposta', Icon: FileDown, text: of(responseCopyText) },
        { id: 'request', label: 'Copiar requisição', Icon: FileUp, text: of(requestCopyText) }, { id: 'exchange', label: 'Copiar requisição e resposta', Icon: Copy, text: of(requestAsText) }, all] };
  }
  const message = plain(first.message).trim();
  const stack = detailAsText(first.detail);
  const actions: CopyAction[] = [{ id: 'message', label: 'Copiar mensagem', Icon: Copy, text: message }];
  if (stack) actions.push({ id: 'stack', label: 'Copiar com a pilha', Icon: Terminal, text: `${message}\n${stack}` });
  const objects = first.detail?.args ?? (first.channel === 'http' ? null : textArgs(message)?.filter(part => typeof part !== 'string'));
  if (objects?.length) actions.push({ id: 'object', label: 'Copiar objeto', Icon: Braces, text: () => argsAsJson(objects) });
  if (members.length > 1) actions.push(all);
  return { actions };
}
