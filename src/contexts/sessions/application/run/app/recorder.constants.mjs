/** What Android and iOS say when an app's own connection refuses the server's certificate. */
export const NATIVE_TRUST_REFUSED = /Trust anchor for certification path not found|PKIX path building failed|NSURLErrorServerCertificateUntrusted|NSURLErrorDomain.{0,20}-1202|certificate for this server is invalid/i;
