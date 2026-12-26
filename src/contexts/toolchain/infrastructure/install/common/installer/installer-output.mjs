// What an installer prints: its progress, the license prompts to answer and the tail its failure is read from.

/**
 * @param {{ child: import('node:child_process').ChildProcess, acceptPrompts?: boolean, totalBytes?: number, onDetail: (name: string) => void, onPercent: (percent: number) => void, report: () => void }} deps
 */
export function createInstallerOutput({ child, acceptPrompts, totalBytes, onDetail, onPercent, report }) {
  let tail = '', promptText = '';
  // The license prompts are answered as they come, however many the tool asks: no fixed number of answers written ahead.
  const accept = () => {
    const prompt = /\(y\/N\)|\[y\/N\]/gi; let consumed = 0;
    for (let found = prompt.exec(promptText); found; found = prompt.exec(promptText)) { child.stdin?.write('y\n'); consumed = prompt.lastIndex; }
    promptText = promptText.slice(consumed).slice(-32);
  };
  return {
    read(chunk) {
      tail = (tail + chunk).slice(-4096);
      if (acceptPrompts) { promptText += chunk; accept(); }
      const text = String(chunk), last = [...text.matchAll(/https?:\/\/\S*\/([^/\s]+\.zip)\.\.\.|Unzipping ([^\r\n]+?)\.\.\./g)].at(-1), name = last?.[1] ?? last?.[2];
      const next = [...text.matchAll(/(\d{1,3})(?:\.\d+)?%/g)].at(-1)?.[1];
      if (name !== undefined) onDetail(name);
      if (next !== undefined && !totalBytes) onPercent(Math.min(100, Number(next)));
      if (name !== undefined || next !== undefined) report();
    },
    tail: () => tail,
  };
}
