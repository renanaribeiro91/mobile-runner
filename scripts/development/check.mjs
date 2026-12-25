import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
async function files(root) {
  const result = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const name = `${root}/${entry.name}`;
    if (entry.isDirectory()) result.push(...await files(name));
    else if (name.endsWith('.mjs')) result.push(name);
  }
  return result;
}
const source = [...await files('src'), ...await files('scripts'), ...await files('tests')];
for (const file of source) {
  const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const result = spawnSync(process.execPath, ['scripts/development/run-tests.mjs', 'tests/unit'], { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
