import { recordClaudeProfile } from '../../../../contexts/agents/infrastructure/claude-profiles.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** The core itself and the agents connected to it. */
export const coreCommands = core => ({
  'task.done': payload => { core.window.windowTasks.done(payload); return {}; },
  'agents.activity': () => core.life.agentActivity(),
  'agents.call': async payload => { await core.usage.record(payload); return {}; },
  'agents.profile': async payload => ({ recorded: await recordClaudeProfile(dataDir, payload?.configDir) }),
  'core.shutdown': async () => { await core.life.shutdown(); return { stopped: true }; },
});
