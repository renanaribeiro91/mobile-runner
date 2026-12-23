// @ts-check
/**
 * A discovered Web app with no contract runs its own `npm start` (usually `ng serve`/`ionic serve`).
 * Plan and Start share this rule, so both bind the same profile into the plan digest.
 */
export function defaultWebProfile(repository, selection, packageText) {
  const manifest = repository?.manifest;
  if (selection.platform !== 'web' || !manifest || (manifest.kind === 'mfe' && manifest.adapterId === 'angular-mfe-web')) return undefined;
  try { return Object.hasOwn(JSON.parse(packageText ?? 'null')?.scripts ?? {}, 'start') ? { command: ['npm', 'run', 'start'] } : undefined; }
  catch { return undefined; }
}

/** What runs: the contract's entry for the selection; only a project without a contract falls back to what was detected. */
export function resolveRunProfile(repository, selection, contractProfile, packageText, { contract = false } = {}) {
  const pipeline = contractProfile ?? (selection.platform === 'web' && !contract ? defaultWebProfile(repository, selection, packageText) : {});
  // The project's single shared Xcode scheme, when the environment did not choose one.
  const detectedScheme = selection.platform === 'ios' ? repository?.manifest?.platforms?.ios?.scheme : undefined;
  return detectedScheme && pipeline && !pipeline.scheme ? { ...pipeline, scheme: detectedScheme } : pipeline;
}
