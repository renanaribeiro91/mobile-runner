// @ts-check
import { requireCondition } from '../../domain/errors.mjs';

export function angularOverlay(input, project) {
  const output = structuredClone(input);
  const config = output.projects?.[project];
  const targets = config?.architect ?? config?.targets;
  requireCondition(targets?.build?.builder === 'ngx-build-plus:browser' && targets?.serve?.builder === 'ngx-build-plus:dev-server', 'CONTRACT_DRIFT');
  targets.build.configurations ??= {};
  targets.serve.configurations ??= {};
  requireCondition(!targets.build.configurations['runner-dev'] && !targets.serve.configurations['runner-dev'], 'OVERLAY_ALREADY_APPLIED');
  targets.build.configurations['runner-dev'] = { optimization: false, sourceMap: false, extractLicenses: false };
  targets.serve.configurations['runner-dev'] = { buildTarget: `${project}:build:runner-dev` };
  return output;
}
