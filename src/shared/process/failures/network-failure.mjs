// @ts-check
import { CERTIFICATE, CONNECTION } from './network-failure.constants.mjs';

/** What a tool's own words prove about the network: a certificate this computer does not accept, a connection that did not open or dropped, or nothing. @param {string} text @returns {'certificate' | 'connection' | undefined} */
export const networkFailureOf = text => CERTIFICATE.test(text) ? 'certificate' : CONNECTION.test(text) ? 'connection' : undefined;
