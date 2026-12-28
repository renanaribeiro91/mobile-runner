// @ts-check
import { constants } from 'node:fs';
import { chmod, copyFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ownedPath, privateDirectory } from '../../../../shared/files/paths/owned-paths.mjs';
import { sanitizeLogEvent } from '../../../../shared/text/secrets/sanitize.mjs';
import { checksOf, resultText } from '../../domain/report/checks/checks.mjs';
import { readChecks } from '../../infrastructure/checks/check-store.mjs';
import { reportFacts, sessionReport } from '../../domain/report/session/session-report.mjs';
import { splitFiles, ticketText } from '../../domain/report/ticket/ticket-text.mjs';
import { SAVED } from './evidence-folder.constants.mjs';

/** Copies what the session has in `source` into `folderName` of the evidence, and answers the names copied. @param {string} directory @param {string} folderName @param {string | null} source */
async function copyAll(directory, folderName, source) {
  const names = source ? (await readdir(source).catch(() => [])).sort() : [];
  if (!source || !names.length) return [];
  await privateDirectory(directory, folderName);
  for (const name of names) {
    const target = await ownedPath(directory, `${folderName}/${name}`);
    await copyFile(path.join(source, name), target, constants.COPYFILE_FICLONE);
    await chmod(target, 0o600);
  }
  return names;
}

/** What the report says about the session itself. @param {any} state @param {string} project */
const factsOf = (state, project) => reportFacts({ ...state, stage: state.stageName && state.stageName !== state.stage ? `${state.stageName} (${state.stage})` : state.stage,
  device: state.device?.name, sourceMode: state.intent?.sourceMode, ref: state.intent?.ref, branch: state.commit?.branch }, { project });

/**
 * The folder of a session for a ticket, the text to paste, and which files go with it (`attach`) or stay in the team (`internal`).
 * @param {{ dataDir: string, read: (id: string) => Promise<{ root: string, state: any }>, logs: (query: object) => Promise<any[]>, projectName: (id: string) => Promise<string>, now: () => Date }} deps
 */
export function createEvidenceFolder({ dataDir, read, logs, projectName, now }) {
  const clean = (/** @type {string} */ value) => sanitizeLogEvent({ message: value }).message;
  const kept = (/** @type {string} */ relative) => ownedPath(dataDir, relative, { existing: true }).catch(() => null);

  return async function evidence(/** @type {string} */ sessionId, { title = '', notes = '', notVerified = [] } = {}) {
    const { root, state } = await read(sessionId);
    const directory = await privateDirectory(dataDir, path.join('evidence', `${now().toISOString().slice(0, 10)}-${sessionId.slice(0, 8)}`));
    /** @type {string[]} */ const files = [];
    const put = async (/** @type {string} */ name, /** @type {string} */ text) => { await writeFile(await ownedPath(directory, name), text, { mode: 0o600 }); files.push(name); };
    const events = (await logs({ sessionId }).catch(() => [])).map(event => ['console', 'http'].includes(event.channel) ? event : { ...event, message: clean(event.message) });
    for (const [kind, folderName] of SAVED) files.push(...(await copyAll(directory, folderName, await kept(`artifacts/${sessionId}/${kind}`))).map(name => `${folderName}/${name}`));
    // The session's requests travel complete (headers and bodies, nothing masked): the owner decided the app's own traffic is evidence as is.
    const requestNames = await copyAll(directory, 'requisicoes', await kept(`sessions/${sessionId}/requests`));
    if (requestNames.length) files.push(`requisicoes/ (${requestNames.length} arquivos)`);
    const report = { title: clean(title) || `Evidência da sessão ${sessionId.slice(0, 8)}`, events, notes: notes && clean(notes), generatedAt: now().toISOString(),
      checks: checksOf(await readChecks(root), notVerified), facts: factsOf(state, state.repositoryId ? await projectName(state.repositoryId) : '') };
    const listed = [...files, 'logs.md', 'resumo.md', 'ticket.md'], split = splitFiles(listed);
    await put('logs.md', sessionReport({ ...report, requestLink: id => requestNames.includes(`${id}.json`) ? `requisicoes/${id}.json` : undefined, files: listed }));
    await put('resumo.md', sessionReport({ ...report, brief: true, files: listed }));
    const ticket = ticketText({ ...report, attach: split.attach });
    await put('ticket.md', ticket);
    return { ...(report.checks ? { result: resultText(report.checks) } : {}), dir: directory, files, ticket, ...split };
  };
}
