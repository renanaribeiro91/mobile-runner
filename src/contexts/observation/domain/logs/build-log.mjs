import { isBracketWarning } from '../../../../shared/text/build-diagnostics.mjs';

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const QUIET_TASK = /^> Task \S+\s+(?:UP-TO-DATE|NO-SOURCE|FROM-CACHE|SKIPPED)$/;
const TASK = /^> Task (\S+)$/;
const WARNING = /^(?:w: |warning: |⚠️|.*:\d+(?::\d+)?: warning: )/;
const ERROR = /^(?:e: |error: |❌|FAILURE: |.*:\d+(?::\d+)?: error: )/;
const DOWNLOAD = /^Download https?:/;
const GRADLE_RESULT = /^BUILD (SUCCESSFUL|FAILED) in (.+)$/;
const XCODE_RESULT = /^\*\* BUILD (SUCCEEDED|FAILED) \*\*$/;
const MAX_DISTINCT_WARNINGS = 15;

/** "72s" -> "1m 12s": the same wording for every tool. */
export function spokenDuration(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** The same warning in another file or line is one warning: place and numbers do not tell it apart. */
const warningKey = line => line.replace(/\S+\.\w+:\d+(?::\d+)?:?/, '').replace(/\d+/g, '#');

/**
 * Turns the lines a build tool prints (Gradle, or xcodebuild through xcbeautify) into what the person reads:
 * a line per task that did work, warnings grouped and counted, errors kept in full, the total time at the end.
 * It only decides what to show; the raw output is saved elsewhere, so nothing it folds is lost.
 * `push(line)` returns lines to show now ({ text, severity?, block? }; `block` names a group that is shown apart from the tool's own lines); `finish()` returns what was held back. Both are safe to call again.
 */
export function createBuildPresenter({ now = Date.now } = {}) {
  const started = now();
  const warnings = new Map();
  let warningCount = 0, quietTasks = 0, downloads = 0, tasks = 0;
  const summary = () => {
    const out = [];
    if (tasks || quietTasks) out.push({ block: 'summary', text: `${tasks + quietTasks} tarefas${quietTasks ? ` (${quietTasks} já em dia, sem trabalho novo)` : ''}` });
    if (downloads) out.push({ block: 'summary', text: `${downloads} ${downloads === 1 ? 'download' : 'downloads'} de dependências` });
    if (warningCount) {
      out.push({ block: 'summary', text: `Avisos: ${warningCount} (${warnings.size} ${warnings.size === 1 ? 'diferente' : 'diferentes'})`, severity: 'warn' });
      const shown = [...warnings.values()].sort((a, b) => b.count - a.count).slice(0, MAX_DISTINCT_WARNINGS);
      for (const item of shown) out.push({ block: 'summary', text: `  ${item.count}x ${item.text}`, severity: 'warn' });
      if (warnings.size > shown.length) out.push({ block: 'summary', text: `  e mais ${warnings.size - shown.length} avisos diferentes (todos na saída completa do passo)`, severity: 'warn' });
    }
    warnings.clear(); warningCount = quietTasks = downloads = tasks = 0;
    return out;
  };
  return {
    push(raw) {
      const line = raw.replace(ANSI, '').trimEnd();
      if (!line.trim()) return [];
      const text = line.trim();
      if (QUIET_TASK.test(text)) { quietTasks++; return []; }
      if (DOWNLOAD.test(text)) { downloads++; return []; }
      if (WARNING.test(text) || isBracketWarning(text)) {
        const key = warningKey(text), known = warnings.get(key);
        warningCount++;
        if (known) known.count++; else warnings.set(key, { count: 1, text });
        return [];
      }
      const task = TASK.exec(text);
      if (task) { tasks++; return [{ text: `Tarefa ${task[1]}` }]; }
      const gradle = GRADLE_RESULT.exec(text), xcode = XCODE_RESULT.exec(text);
      if (gradle || xcode) {
        const ok = (gradle?.[1] ?? xcode[1]) !== 'FAILED';
        const took = gradle ? gradle[2] : spokenDuration(now() - started);
        return [...summary(), { text: ok ? `Concluído em ${took}` : `Falhou em ${took}`, severity: ok ? 'info' : 'error' }];
      }
      return [{ text: line, ...(ERROR.test(text) ? { severity: 'error' } : {}) }];
    },
    /** What the verdict line did not already flush (a tool that was killed or crashed still gets its counts). */
    finish: summary,
  };
}
