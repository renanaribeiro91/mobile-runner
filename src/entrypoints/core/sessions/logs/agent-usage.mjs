import os from 'node:os';
import path from 'node:path';
import { createSessionUsage } from '../../../../contexts/agents/application/session-usage.mjs';
import { createTranscripts } from '../../../../contexts/agents/infrastructure/claude-transcript.mjs';
import * as files from '../../../../contexts/agents/infrastructure/usage-files.mjs';
import { readSession } from '../../../../contexts/sessions/application/store/session-store.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** What the agents spent on each session; the window hears when one works on it. */
export const createUsage = core => createSessionUsage({ files, requestsOf: createTranscripts(), homeDir: path.join(os.homedir(), '.claude'),
  rootOf: async sessionId => (await readSession(dataDir, sessionId)).root, onCall: sessionId => core.window.emit('usage.changed', { sessionId }) });
