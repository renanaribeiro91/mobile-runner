#!/usr/bin/env node
// Uso: node scripts/videos/recording/record.mjs <1-6|all> [--out <dir>] [--no-captions]
import path from 'node:path';
import { readdir } from 'node:fs/promises';
import { Skip } from '../lib/environment/env.mjs';

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const out = path.resolve(flag('--out') ?? 'videos-out');
const captions = !args.includes('--no-captions');
const which = args.find(a => !a.startsWith('--'));
const scenesDir = path.join(import.meta.dirname, 'scenes');
const files = (await readdir(scenesDir)).filter(f => /^\d\d-.*\.mjs$/.test(f)).sort();
const chosen = which === 'all' ? files : files.filter(f => Number(f.slice(0, 2)) === Number(which));
if (!which || !chosen.length) { console.error('Uso: node scripts/videos/recording/record.mjs <1-6|all> [--out <dir>] [--no-captions]'); process.exit(2); }

let failed = 0;
for (const file of chosen) {
  const scene = (await import(path.join(scenesDir, file))).default;
  console.log(`== Cena ${scene.id}: ${scene.title}`);
  try {
    const report = await scene.run({ outDir: out, captions });
    if (report.status === 'OK') console.log(`OK ${report.video} (${report.durationSec}s)`);
  } catch (error) {
    if (error instanceof Skip) { console.log(`PULADA: ${error.message}`); continue; }
    failed++; console.error(`FALHOU: ${error.message}`); }
}
process.exit(failed ? 1 : 0);
