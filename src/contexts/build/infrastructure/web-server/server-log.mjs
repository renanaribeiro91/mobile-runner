import path from 'node:path';
import { createOutputBlocks } from '../../../../shared/process/execution/output-blocks.mjs';
import { buildDiagnostics, redactableValues } from '../../../../shared/text/build-diagnostics.mjs';
import { sessionLogStore } from '../../../observation/infrastructure/logs/storage/shared-log-stores.mjs';
import { sessionWorkspace } from '../../../toolchain/infrastructure/environment/project-command.mjs';

const MAX_LINES = 1000;
const MAX_LINE_BYTES = 16384;
const KEPT_LINES = 5;
/** The builder's own verdict that the first build failed: a watching server stays up without the app, so waiting for it is pointless. */
const BUILD_FAILED = /^(?:✖ )?Failed to compile|^Application bundle generation failed/;

/** What the project's server writes, in the session's log. The values of the project's variables are redacted before the generic token patterns. */
export function createServerLog({ root, env, onBuildFailed, onWriteFailed }) {
  const store = sessionLogStore({ sessionRoot: root, sessionId: path.basename(root) });
  const secretValues = redactableValues(env), workspace = sessionWorkspace(root), lastLines = [];
  const append = entry => store.append({ channel: 'build', ts: new Date().toISOString(), ...entry });
  let writes = Promise.resolve();
  const blocks = createOutputBlocks({ secretValues, workspace, emit: block => {
    writes = writes.then(async () => {
      if (!await append({ code: 'MFE_BUILD_DIAGNOSTIC', source: 'Servidor do projeto', ...block })) throw new Error('MFE_LOG_WRITE_FAILED');
    }).catch(onWriteFailed);
  } });

  return {
    explained: () => lastLines.length > 0,
    write(stream, lines) {
      if (!Array.isArray(lines) || lines.length > MAX_LINES) return;
      for (const line of lines) {
        if (typeof line !== 'string' || Buffer.byteLength(line) > MAX_LINE_BYTES) continue;
        blocks.push(stream, line);
        for (const { message } of buildDiagnostics(line, secretValues, workspace).lines) {
          lastLines.push(message.trim());
          if (BUILD_FAILED.test(message.trim())) onBuildFailed();
        }
        lastLines.splice(0, lastLines.length - KEPT_LINES);
      }
    },
    async flush() { blocks.flush(); await writes; },
    async exited({ code, signal }) {
      const how = signal ? `sinal ${signal}` : `código ${code}`;
      await append({ severity: 'error', code: 'MFE_PROCESS_EXIT',
        message: `O servidor do projeto encerrou (${how}).${lastLines.length ? ` Últimas linhas: ${lastLines.join(' | ')}` : ''}` }).catch(() => {});
    },
    close: () => store.close(),
  };
}
