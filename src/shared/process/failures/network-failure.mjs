// @ts-check
const CERTIFICATE = /PKIX|certificate|\bCERT_|SELF_SIGNED|UNABLE_TO_(?:VERIFY|GET_ISSUER)|DEPTH_ZERO/i;
const CONNECTION = /UnknownHost|SSLHandshake|Connection (?:refused|reset|timed out)|Connect timed out|Read timed out|SocketTimeoutException|Network is unreachable|Could not (?:fetch|reach|resolve)|getaddrinfo|E(?:CONNRESET|CONNREFUSED|TIMEDOUT|NOTFOUND|AI_AGAIN|NETUNREACH|HOSTUNREACH)\b|Net::(?:Open|Read)Timeout/i;

/** What a tool's own words prove about the network: a certificate this computer does not accept, a connection that did not open or dropped, or nothing. @param {string} text @returns {'certificate' | 'connection' | undefined} */
export const networkFailureOf = text => CERTIFICATE.test(text) ? 'certificate' : CONNECTION.test(text) ? 'connection' : undefined;
