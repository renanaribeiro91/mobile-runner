export const CI_NODE = /\bnode:v?(\d+(?:\.\d+){0,2})|\bnode-version:\s*['"]?v?(\d+(?:\.\d+){0,2})/;
export const VERSION = /^v?(\d+(?:\.\d+){0,2})$/;
export const CI_FILES = ['.gitlab-ci.yml', 'bitbucket-pipelines.yml', 'Jenkinsfile', 'Dockerfile'];
/** Where the Runner looks for a Node version, in this order after the contract, .nvmrc/.node-version and engines.node. */
export const NODE_DECLARERS = Object.freeze(['.mobile-runner.json ("node")', '.nvmrc', '.node-version', 'package.json (engines.node, volta.node)', '.tool-versions', ...CI_FILES, '.github/workflows/*.yml (setup-node, imagem node)']);
