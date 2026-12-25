// @ts-check
export const CERTIFICATE = /PKIX|certificate|\bCERT_|SELF_SIGNED|UNABLE_TO_(?:VERIFY|GET_ISSUER)|DEPTH_ZERO/i;
export const CONNECTION = /UnknownHost|SSLHandshake|Connection (?:refused|reset|timed out)|Connect timed out|Read timed out|SocketTimeoutException|Network is unreachable|Could not (?:fetch|reach|resolve)|getaddrinfo|E(?:CONNRESET|CONNREFUSED|TIMEDOUT|NOTFOUND|AI_AGAIN|NETUNREACH|HOSTUNREACH)\b|Net::(?:Open|Read)Timeout/i;
