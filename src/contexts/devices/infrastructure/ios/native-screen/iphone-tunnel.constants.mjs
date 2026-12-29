// @ts-check
export const REMOTECTL = '/usr/libexec/remotectl';
export const NETSTAT = '/usr/sbin/netstat';
/** Ports that may be the phone's list of services: the program tries them in this order. */
export const MOST_PORTS = 4;
/** macOS closes the tunnel some ten seconds after the last command that used it. */
export const RENEW_MS = 4000;
/** Longer than any session; the command ends with the screen. */
export const HOLD_S = 86400;
