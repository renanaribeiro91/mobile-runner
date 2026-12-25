export const INSTALL_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'peerDependenciesMeta', 'bundleDependencies', 'bundledDependencies', 'overrides', 'workspaces', 'engines', 'packageManager', 'os', 'cpu'];
export const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare'];
export const MANAGER_CONFIGS = ['.yarnrc.yml', 'pnpm-workspace.yaml'];
// Where packages come from and how the installer authenticates stay with the Runner; everything else in the project's .npmrc applies as in its CI.
export const RUNNER_NPM_KEYS = /^(?:registry|@[^:]+:registry|\/\/.*|_auth.*|_password|username|email|always-auth|cafile|ca|cert|key|strict-ssl|proxy|https-proxy|noproxy|cache|cache-dir|store-dir|userconfig|globalconfig|prefix)$/i;
