// @ts-check
import { errorMessages } from '../../../shared/domain/errors/error-messages.mjs';

const opLine = (/** @type {string} */ op, /** @type {any} */ info) => info.via ? `${op}: ${info.via}${info.degraded ? ` (limitado: ${info.reason})` : ''}` : `${op}: indisponível (${info.reason})`;
/** @param {any} report */
export const capabilitiesText = report => [`Plataforma ${report.platform} · estado ${report.state}${report.mode ? ` · modo ${report.mode}${report.modeReason ? ` (agente do iPhone indisponível: ${report.modeReason})` : ''}` : ''}`,
  ...(report.battery ? [`Bateria: ${report.battery.level}%${report.battery.charging ? ', carregando' : ''}.${report.battery.warning ? ` ${report.battery.warning}` : ''}`] : []), ...(report.code ? [`Controle: ${errorMessages[report.code] ?? report.code}${report.reason ? ` Motivo: ${report.reason}.` : ''}${report.action ? ' Chame device_capabilities com retry para tentar de novo.' : ''}`] : []), ...(!report.code && !report.ops && report.reason ? [report.reason] : []), ...Object.entries(report.ops ?? {}).map(([op, info]) => opLine(op, info)),
  ...(report.operations ? ['Mudanças no aparelho (device_app, device_environment):', ...Object.entries(report.operations).map(([op, info]) => opLine(op, info))] : [])].join('\n');
/** @param {any} done */
export const operationText = done => `${done.resumo}.${done.resultado === undefined ? '' : ` ${JSON.stringify(done.resultado)}`}${done.limite ? ` Limite: ${done.limite}` : ''}`;
