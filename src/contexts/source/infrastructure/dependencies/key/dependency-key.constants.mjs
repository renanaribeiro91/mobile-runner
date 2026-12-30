export const INSTALL_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'peerDependenciesMeta', 'bundleDependencies', 'bundledDependencies', 'overrides', 'workspaces', 'engines', 'packageManager', 'os', 'cpu'];
/** Where a package.json names the packages it needs. */
export const DEPENDENCY_GROUPS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
export const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare'];
export const MANAGER_CONFIGS = ['.yarnrc.yml', 'pnpm-workspace.yaml'];
// Where packages come from and how the installer authenticates stay with the Runner; everything else in the project's .npmrc applies as in its CI.
export const RUNNER_NPM_KEYS = /^(?:registry|@[^:]+:registry|\/\/.*|_auth.*|_password|username|email|always-auth|cafile|ca|cert|key|strict-ssl|proxy|https-proxy|noproxy|cache|cache-dir|store-dir|userconfig|globalconfig|prefix)$/i;
