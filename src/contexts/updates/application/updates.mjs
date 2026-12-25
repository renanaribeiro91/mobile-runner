// @ts-check
// Updates come from version tags (vX.Y.Z) of the product's repository; the app is rebuilt locally. This is what the rest of the app (and install.sh) calls.
export { compareVersions, preparingNow } from '../domain/versions.mjs';
export { readInstall } from '../infrastructure/install-record.mjs';
export { defaultGit, stripCredentials } from '../infrastructure/update-tools.mjs';
export { buildApp, retargetLockfile } from '../infrastructure/build-app.mjs';
export { checkForUpdate } from './check-update.mjs';
export { prepareUpdate } from './prepare-update.mjs';
export { applyUpdate } from './apply-update.mjs';
export { leftoverMatcher, sweepPrevious } from './sweep-leftovers.mjs';
