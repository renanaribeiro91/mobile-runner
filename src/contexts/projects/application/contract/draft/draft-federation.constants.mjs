export const CONFIG_FILES = ['webpack.config.js', 'webpack.config.cjs', 'webpack.config.mjs', 'webpack.config.ts', 'federation.config.js', 'federation.config.mjs', 'federation.config.json'];
export const MANIFEST_FILES = ['federation.manifest.json', 'src/assets/federation.manifest.json', 'public/federation.manifest.json', 'public/assets/federation.manifest.json'];
export const FEDERATION = /ModuleFederationPlugin|withModuleFederationPlugin|withNativeFederation|withFederation/;
export const EXPOSES = /\bexposes\s*:/;
export const LOADS_REMOTES = /\bremotes\s*:|loadRemoteModule\(/;
export const MAX_REMOTE_INPUTS = 16;
