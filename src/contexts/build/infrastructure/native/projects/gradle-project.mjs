import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';

const capitalize = text => text[0].toUpperCase() + text.slice(1);

/** The names of the flavors declared in `productFlavors { ... }` (brace-balanced, whatever the indentation); null when the file declares none. */
export function flavorNames(source) {
  const open = source.search(/productFlavors\s*\{/);
  if (open < 0) return null;
  const names = [];
  let depth = 0, head = '';
  for (let index = source.indexOf('{', open) + 1; index < source.length; index++) {
    const char = source[index];
    if (char === '{') { if (depth++ === 0) { const name = /([A-Za-z][A-Za-z0-9_]*)"?\)?\s*$/.exec(head)?.[1]; if (name) names.push(name); } head = ''; }
    else if (char === '}') { if (depth-- === 0) break; head = ''; }
    else if (depth === 0) head += char;
  }
  return names;
}

// Gradle task for this environment: the flavor the manifest maps to it, else a flavor with its name; no flavors → plain build type.
export async function gradleTask(work, stage, flavorChoice, flavorByStage = {}) {
  let source = '';
  for (const name of ['build.gradle', 'build.gradle.kts']) source ||= await readFile(path.join(work, 'android/app', name), 'utf8').catch(() => '');
  const flavors = flavorNames(source);
  if (!flavors) return 'assembleDebug';
  const chosen = flavorChoice ?? flavorByStage?.[stage];
  const flavor = chosen ? flavors.find(name => name === chosen) : flavors.find(name => name.toLowerCase() === stage);
  requireCondition(flavor, 'STAGE_UNSUPPORTED', { flavors });
  return `assemble${capitalize(flavor)}Debug`;
}

// Windows runs only the wrapper's .bat; elsewhere bash runs the script whatever its mode.
export const gradleLauncher = hostPlatform => hostPlatform === 'win32' ? ['android/gradlew.bat'] : ['bash', 'android/gradlew'];
