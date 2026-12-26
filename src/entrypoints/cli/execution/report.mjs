import { errorMessages } from '../../../shared/domain/errors/error-messages.mjs';
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { MARKS } from './report.constants.mjs';

/** Checklist text for the commands people read; every other result stays JSON. */
export function humanReport(command, result) {
  const items = command === 'doctor' ? result?.prerequisites : command === 'session.plan' ? result?.items : null;
  if (!Array.isArray(items)) return null;
  const lines = items.map(item => {
    const head = `${MARKS[item.status] ?? '✗'} ${item.message ?? item.id}`;
    const help = item.status === 'ok' ? [] : [item.action && `    → ${item.action}`, item.prerequisite?.url && `    ${item.prerequisite.url}`].filter(Boolean);
    return [head, ...help].join('\n');
  });
  const summary = command === 'session.plan'
    ? `Plano: ${result.status}${result.planDigest ? `\nPara iniciar: mobile-runner session start <mesmas opções> --plan-digest ${result.planDigest}` : ''}`
    : `${items.filter(item => !['ok', 'warn'].includes(item.status)).length} pendente(s). Detalhes: mobile-runner doctor --json`;
  return `${lines.join('\n')}\n\n${summary}\n`;
}

const message = code => ['ARGUMENT_INVALID', 'COMMAND_INVALID'].includes(code) ? `${errorMessages[code]} Rode o comando com --help para ver o uso correto.` : errorMessages[code];

/** What the terminal says of a failure: never raw OS errors, arguments, URL values or child output. */
export function failureReport(error) {
  if (!(error instanceof RunnerError)) return { status: 'FAILED', code: 'RUNNER_IO_FAILURE' };
  const { code, details } = error, text = message(code);
  // `reason` is the detected package manager (static inspection value).
  const detail = code === 'PACKAGE_LAYOUT_UNSUPPORTED' && typeof details?.reason === 'string' ? `Detectado: ${details.reason}.` : undefined;
  return { status: 'FAILED', code, ...(text ? { message: text } : {}), ...(detail ? { detail } : {}), ...(Array.isArray(details?.prerequisites) ? { prerequisites: details.prerequisites } : {}) };
}
