/** The policy of the page served by Vite while the Runner is developed; the installed one uses APP_CSP. */
export const DEV_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src http://127.0.0.1:*; frame-ancestors 'none'";
