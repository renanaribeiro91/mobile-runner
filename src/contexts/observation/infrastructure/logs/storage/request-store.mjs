import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../../shared/files/owned-paths.mjs';

const ID = /^[0-9a-z]{9}-[0-9a-z]{1,4}$/;
const TEXT_TYPE = /^text\/|json|xml|javascript|ecmascript|x-www-form-urlencoded|svg|graphql|yaml|csv/i;
const bodyFile = (id, part) => `requests/${id}.${part}.body`;

/** How a body is shown: JSON formatted, other text as is, anything else by type and size only. */
export function bodyKind(contentType, size) {
  if (!size) return 'empty';
  if (/json/i.test(contentType ?? '')) return 'json';
  return TEXT_TYPE.test(contentType ?? '') ? 'text' : 'binary';
}
const header = (headers, name) => Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1];

/**
 * One request of a Web session, complete (full address, every header, both bodies), in the session's own folder so it
 * leaves with the session. The log line only points here by id; nothing in this file is masked or truncated.
 */
export async function saveRequest(sessionRoot, id, record, { requestBody, responseBody } = {}) {
  requireCondition(ID.test(id), 'LOG_QUERY_INVALID');
  await mkdir(await ownedPath(sessionRoot, 'requests'), { recursive: true, mode: 0o700 });
  const parts = { request: requestBody, response: responseBody };
  const sizes = {};
  await Promise.all(Object.entries(parts).map(async ([part, body]) => {
    sizes[part] = body?.length;
    if (body?.length) await writeFile(await ownedPath(sessionRoot, bodyFile(id, part)), body, { mode: 0o600 });
  }));
  await writeFile(await ownedPath(sessionRoot, `requests/${id}.json`), JSON.stringify({ ...record, requestSize: sizes.request, responseSize: sizes.response }), { mode: 0o600 });
}

/** Above this a JSON body is shown as it arrived: parsing and re-indenting it would hold the core. */
export const FORMAT_LIMIT = 2 * 1024 * 1024;

function shown(buffer, kind) {
  const text = buffer.toString('utf8');
  if (kind !== 'json' || buffer.length > FORMAT_LIMIT) return text;
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
}

/** The detail the screen and the agents open on demand: the record, with each text body read and formatted; a binary body only by type, size and file. */
export async function readRequest(sessionRoot, id) {
  requireCondition(ID.test(id), 'LOG_QUERY_INVALID');
  let record;
  try { record = JSON.parse(await readFile(await ownedPath(sessionRoot, `requests/${id}.json`), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const part = async (name, headers, size) => {
    const contentType = header(headers, 'content-type');
    // A response that announces content but arrived with none (the WebView answered from the app itself) is not an empty response.
    const announced = Number(header(headers, 'content-length') ?? 0);
    const kind = !size && name === 'response' && announced > 0 && ![204, 304].includes(record.status) ? 'unavailable' : bodyKind(contentType, size);
    const file = await ownedPath(sessionRoot, bodyFile(id, name));
    if (kind === 'empty') return { kind, size: 0, contentType };
    if (kind === 'unavailable') return { kind, size: 0, contentType, announced };
    if (kind === 'binary') return { kind, size, contentType, path: file };
    return { kind, size, contentType, path: file, text: shown(await readFile(file), kind) };
  };
  return { ...record, request: await part('request', record.requestHeaders, record.requestSize),
    response: await part('response', record.responseHeaders, record.responseSize) };
}

/** Copies one body to a file the person chose. */
export async function exportBody(sessionRoot, id, part, destination) {
  requireCondition(ID.test(id) && ['request', 'response'].includes(part), 'LOG_QUERY_INVALID');
  const file = await ownedPath(sessionRoot, bodyFile(id, part));
  await stat(file);
  await copyFile(file, destination);
}
