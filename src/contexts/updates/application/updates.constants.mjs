// @ts-check
import { productPackage } from '../../../shared/files/paths.mjs';

export const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const NETWORK = /could not resolve|unable to access|connection (refused|reset|timed out)|timed out|network is unreachable|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|E407|UNABLE_TO_GET_ISSUER|SELF_SIGNED|certificate/i;
export const AUTH = /authentication failed|could not read username|permission denied|E401|E403|403 forbidden|401 unauthorized/i;
export const MINUTE = 60_000;
/** A download is stuck after this long without git writing its progress (never less than the old 5-minute limit). */
export const DOWNLOAD_IDLE_MS = 5 * MINUTE;
/** Where versions are published: the product's own repository, so an install follows it wherever its folder was cloned from (another remote, one off the network). */
export const UPDATE_SOURCE = productPackage.repository?.url || 'origin';
export const LSREGISTER = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
export const LEFTOVER = /\.(?:discard-\d+|swap)$/;
