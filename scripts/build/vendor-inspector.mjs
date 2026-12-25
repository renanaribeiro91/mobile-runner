// Packages the inspector's frontend and page agent into dist/inspector from the pinned devDependencies: no download at runtime.
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'dist/inspector');
const frontend = path.join(root, 'node_modules/chii/public/front_end');
// Entry points and tests of other hosts (Node, workers, Lighthouse) that this inspector never opens.
const skip = new Set(['Tests.js', 'legacy_test_runner', 'integration_test_runner.html', 'devtools_app.html', 'inspector.html', 'js_app.html', 'ndb_app.html', 'node_app.html', 'worker_app.html',
  'devtools_app', 'inspector', 'js_app', 'ndb_app', 'node_app', 'worker_app', 'lighthouse_worker', 'lighthouse']);

// Tools of DevTools that the inspector's three tabs never reach (the Runner's own Logs cover console and network, its own panels cover storage).
const unusedPanels = ['recorder', 'profiler', 'security', 'media', 'animation', 'explain', 'web_audio', 'webauthn', 'performance_monitor', 'layers', 'linear_memory_inspector']
  .map(name => `panels/${name}`).concat(['third_party/puppeteer', 'third_party/puppeteer-replay', 'entrypoints/heap_snapshot_worker', 'entrypoints/wasmparser_worker', 'third_party/wasmparser']);

const size = directory => readdirSync(directory, { withFileTypes: true }).reduce((total, entry) => total + (entry.isDirectory() ? size(path.join(directory, entry.name)) : statSync(path.join(directory, entry.name)).size), 0);

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'agent'), { recursive: true });
await cp(frontend, path.join(out, 'ui'), { recursive: true, filter: source => !skip.has(path.basename(source)) && !source.endsWith('.map') && !unusedPanels.includes(path.relative(frontend, source)) });
await cp(path.join(root, 'node_modules/chobitsu/dist/chobitsu.js'), path.join(out, 'agent/chobitsu.js'));
await cp(path.join(root, 'node_modules/chii/LICENSE'), path.join(out, 'LICENSE-chii'));
await cp(path.join(root, 'node_modules/chobitsu/LICENSE'), path.join(out, 'LICENSE-chobitsu'));
// Fontes keeps Page, the editor and the debugger: the "drop a folder to sync with the workspace" hint is cut from the empty editor (the Runner has no workspace to sync).
const sources = path.join(out, 'ui/panels/sources/sources.js');
const workspaceHint = ',{actionId:"sources.add-folder-to-workspace",description:yi(wi.workspaceDropInAFolderToSyncSources),isWorkspace:!0}';
const original = await readFile(sources, 'utf8');
if (!original.includes(workspaceHint)) throw new Error('A dica do workspace mudou de forma no front_end: ajuste scripts/vendor-inspector.mjs.');
await writeFile(sources, original.replace(workspaceHint, ''));
await stat(path.join(out, 'ui/chii_app.html'));
console.log(`inspector: ${(size(out) / 1048576).toFixed(1)} MB em dist/inspector`);
