// Único lugar com a URL de fallback. Usada só quando o npm do usuário não define registry.
// npm's own default: a private registry comes from the project's .npmrc, the user's ~/.npmrc or the Runner settings.
export const FALLBACK_REGISTRY_URL = 'https://registry.npmjs.org/';
// Erros de cadeia TLS que indicam certificado intermediário ausente no servidor do registry.
export const TLS_CHAIN_ERRORS = new Set(['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY']);
export const PING_CONFIG_KEYS = ['strict-ssl', 'cafile', 'ca', 'proxy', 'https-proxy', 'noproxy', 'always-auth'];
export const PING_ENV_KEYS = ['PATH', 'SystemRoot', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY',
  'https_proxy', 'http_proxy', 'no_proxy', 'NODE_EXTRA_CA_CERTS', 'NODE_USE_SYSTEM_CA',
  'npm_config_ca', 'npm_config_cafile', 'npm_config_proxy', 'npm_config_https_proxy',
  'npm_config_noproxy'];
