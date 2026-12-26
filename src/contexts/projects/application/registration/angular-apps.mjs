import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { parseJson } from '../../infrastructure/inspection/packages/package-facts.mjs';
import { MAX_CONFIGURATIONS } from './inspect-projects.constants.mjs';
import { ANGULAR_NAME, CONFIGURATION_NAME } from '../../domain/layout/angular-names.constants.mjs';

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function targetOf(project, name) {
  return project?.architect?.[name] ?? project?.targets?.[name];
}

function validRoot(root) {
  return root === '' || root === '.' || (typeof root === 'string' && !root.startsWith('/') &&
    !root.includes('\\') && root.split('/').every(part => part && part !== '.' && part !== '..'));
}

/** The apps an angular.json holds; what is wrong with one of them goes to `issues` and the others still count. */
export async function angularApps(revision, { root: packageRoot, at, files }, facts, issues) {
  const angular = parseJson(await revision.evidence(facts, files.angular, 'angular-inspector'));
  requireCondition(isRecord(angular?.projects), 'INSPECTION_INVALID');
  const apps = [];
  for (const [name, project] of Object.entries(angular.projects)) {
    if (!ANGULAR_NAME.test(name) || !project || typeof project !== 'object') { issues.push({ code: 'INSPECTION_INVALID', packageRoot }); continue; }
    const serve = targetOf(project, 'serve'), build = targetOf(project, 'build');
    if (project.projectType === 'library' || (!serve && !build)) continue;
    const declared = project.root ?? '.';
    if (!validRoot(declared)) { issues.push({ code: 'INSPECTION_INVALID', packageRoot }); continue; }
    const projectRoot = declared === '' || declared === '.' ? packageRoot : at(declared);
    if (projectRoot !== '.' && !revision.names.some(file => file.startsWith(`${projectRoot}/`))) { issues.push({ code: 'APP_ROOT_MISSING', packageRoot, projectRoot }); continue; }
    apps.push({ name, projectRoot, kind: 'angular', targets: { serve: Boolean(serve), build: Boolean(build) },
      // Build configurations name the project's own environments (development, staging, production…).
      angularConfigurations: Object.keys(build?.configurations ?? {}).filter(key => CONFIGURATION_NAME.test(key)).slice(0, MAX_CONFIGURATIONS) });
  }
  return apps;
}

export async function ionicApp(revision, { root, pkg, files }, facts, contract) {
  if (files.ionic) parseJson(await revision.evidence(facts, files.ionic, 'ionic-inspector'));
  const serve = typeof pkg.scripts?.start === 'string' || Boolean(contract?.platforms?.includes('web'));
  return { name: pkg.name, projectRoot: root, kind: 'ionic', targets: { serve, build: typeof pkg.scripts?.build === 'string' } };
}
