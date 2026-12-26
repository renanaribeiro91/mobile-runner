// The server itself says it only takes some networks.
export const NOT_ALLOWED = /IP allow list/i;
// The server was not reached from here (no internet, VPN off, no DNS, timeout).
export const NETWORK_DOWN = /Could not resolve host|Temporary failure in name resolution|Failed to connect|Connection (?:refused|timed out|reset)|Network is unreachable|Operation timed out|Proxy CONNECT|SSL_ERROR_SYSCALL|Connection closed by/i;
// The server answered but refused this machine's Git credentials: a login or permission problem, not the network.
export const ACCESS_DENIED = /Authentication failed|Repository not found|could not read Username|Permission denied|terminal prompts disabled|returned error: 40[13]/i;
/** What the person's terminal gives Git to reach a server: their proxy, SSH agent and Git configuration files. */
export const REMOTE_PASSTHROUGH = ['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'all_proxy', 'no_proxy', 'SSH_AUTH_SOCK', 'GIT_SSH', 'GIT_SSH_COMMAND', 'GIT_CONFIG_SYSTEM', 'GIT_CONFIG_GLOBAL', 'XDG_CONFIG_HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'ProgramData'];
export const DIVIDER = '\u001f';
/** What reaches a server: logins, address rewrites, proxy and SSH settings. */
export const REMOTE_SETTING = /^(?:credential\.|url\.|https?\.|protocol\.|core\.(?:sshcommand|askpass)$)/i;
/** The catalog code of each reason the server did not give a branch. */
export const REMOTE_PROBLEMS = { network: 'BRANCH_REMOTE_UNREACHABLE', unknown: 'BRANCH_REMOTE_UNREACHABLE', denied: 'BRANCH_REMOTE_ACCESS_DENIED', 'not-allowed': 'BRANCH_REMOTE_NOT_ALLOWED', address: 'BRANCH_REMOTE_ADDRESS_INVALID' };
