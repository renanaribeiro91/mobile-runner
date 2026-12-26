import { mkdir, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { resolveBinary } from '../../../../src/shared/process/execution/binary/resolve-binary.mjs';

const exec = promisify(execFile);
const defaultContract = {
  schemaVersion: 3,
  environments: { dsv: { name: 'Desenvolvimento', web: { scripts: ['start'] } }, prd: { name: 'Produção', web: { scripts: ['start'] } } },
};

/** A generic Angular app (Capacitor with `native`) in a fresh git repository, with a valid `.mobile-runner.json`. Nothing here names a company. */
export async function createProjectRepo(directory, { name = 'photo-gallery', contract = defaultContract, nodeVersion = '22.11.0', native = false } = {}) {
  await mkdir(directory, { recursive: true });
  const git = await resolveBinary('git');
  const runGit = (...args) => exec(git, ['-C', directory, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args]);
  await runGit('init', '-b', 'main');
  await writeFile(path.join(directory, 'package.json'), JSON.stringify({ name, scripts: { start: 'ng serve' } }));
  await writeFile(path.join(directory, 'angular.json'), JSON.stringify({ projects: { app: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  await writeFile(path.join(directory, '.nvmrc'), `${nodeVersion}\n`);
  if (contract) await writeFile(path.join(directory, '.mobile-runner.json'), JSON.stringify(contract));
  if (native) {
    await writeFile(path.join(directory, 'capacitor.config.json'), JSON.stringify({ appId: 'com.example.gallery', appName: 'Photo Gallery', webDir: 'www' }));
    await mkdir(path.join(directory, 'android/app'), { recursive: true });
    await writeFile(path.join(directory, 'android/app/build.gradle'), 'android {\n  namespace "com.example.gallery"\n  defaultConfig { applicationId "com.example.gallery" }\n}\n');
    await mkdir(path.join(directory, 'ios/App/App.xcodeproj/xcshareddata/xcschemes'), { recursive: true });
    await writeFile(path.join(directory, 'ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme'), '<Scheme />\n');
    await writeFile(path.join(directory, 'ios/App/App.xcodeproj/project.pbxproj'), 'PRODUCT_BUNDLE_IDENTIFIER = com.example.gallery;\n');
  }
  await runGit('add', '.'); await runGit('commit', '-m', 'fixture');
  return directory;
}
