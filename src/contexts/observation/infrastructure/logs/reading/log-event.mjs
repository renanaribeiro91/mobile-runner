import { readFile } from 'node:fs/promises';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { sanitizeLogEvent } from '../../../../../shared/text/secrets/sanitize.mjs';

const ajv = new Ajv(); addFormats(ajv);
export const validLogEvent = ajv.compile(JSON.parse(await readFile(new URL('../../../../../contracts/schemas/log-event.schema.json', import.meta.url), 'utf8')));

let idCounter = 0;
/** Time-ordered id of a log event: 9 base-36 digits of the millisecond, then a two-digit counter that tells apart events of the same millisecond and keeps their text order. */
export const newEventId = (ts = Date.now()) => `${ts.toString(36).padStart(9, '0')}-${(idCounter++ % 1296).toString(36).padStart(2, '0')}`;
/** The id of an event written before ids existed comes from its time alone. */
export const eventId = event => event.id ?? `${Date.parse(event.ts).toString(36).padStart(9, '0')}-0`;

/**
 * What a log line shows. The app's own traffic is kept as it arrived (owner's decision): the console text and the Runner browser's
 * request lines are not redacted. A coded HTTP record keeps only its code (the native proxy's metadata); everything the Runner
 * itself writes (build, Runner, device logs) is redacted so its own secrets never reach a log.
 */
const redacted = event => {
  const clean = sanitizeLogEvent(event);
  return event.lines ? { ...clean, lines: clean.message.split('\n') } : clean;
};
export const shownLog = event => event.channel === 'console' || (event.channel === 'http' && !event.code) ? event
  : event.channel === 'http' ? { ...event, message: `HTTP ${event.code}` } : redacted(event);

/** The device's own log is the loud origin. */
export const isDeviceLog = event => event.channel === 'android' || event.channel === 'ios';
