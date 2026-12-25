export const PROBE_TIMEOUT_MS = 800;
export const SAMPLE_CHARS = 1024;
export const ENOUGH_CHARS = 16;
export const HTML_PAGE = /^(?:<!doctype\s+html|<html\b)/i;
// Dev servers may bind IPv4 or IPv6 loopback.
export const LOOPBACKS = ['127.0.0.1', '[::1]'];
