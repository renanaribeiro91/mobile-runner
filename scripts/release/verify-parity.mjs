// The package must carry exactly what the tests ran: every file of dist/, electron/, src/ and vendor/ inside the packed app.asar has the same bytes as the working tree.
// Usage: node scripts/release/verify-parity.mjs "<path to Mobile Runner.app>"  (or to an app.asar). Fails with the list of files that differ or are missing.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const asar = createRequire(import.meta.url)('@electron/asar');
const root = path.resolve(import.meta.dirname, '../..');
const given = process.argv[2];
if (!given) { console.error('Uso: node scripts/release/verify-parity.mjs <Mobile Runner.app | app.asar>'); process.exit(2); }
const archive = given.endsWith('.asar') ? given : path.join(given, 'Contents/Resources/app.asar');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
// Tests ship nowhere else than the repository: the package only needs the runtime files.
const walk = async directory => (await Promise.all((await readdir(directory, { withFileTypes: true })).map(entry => entry.isDirectory() ? walk(path.join(directory, entry.name)) : [path.join(directory, entry.name)]))).flat();

const problems = [];
let compared = 0;
for (const folder of ['dist', 'electron', 'src', 'vendor']) {
  for (const file of await walk(path.join(root, folder))) {
    const relative = path.relative(root, file);
    if (/\.test\.mjs$/.test(relative)) continue;
    let packed;
    try { packed = asar.extractFile(archive, relative); } catch { problems.push(`falta no pacote: ${relative}`); continue; }
    compared++;
    if (sha(packed) !== sha(await readFile(file))) problems.push(`difere do repositório: ${relative}`);
  }
}
await stat(archive);
if (problems.length) { console.error(`${problems.length} divergência(s) entre o pacote e o que os testes rodaram:\n${problems.slice(0, 40).join('\n')}`); process.exit(1); }
console.log(`paridade ok: ${compared} arquivos de dist/, electron/, src/ e vendor/ idênticos aos do repositório`);
