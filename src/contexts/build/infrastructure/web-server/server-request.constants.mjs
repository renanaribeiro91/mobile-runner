export const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const ANGULAR_NAME = /^[A-Za-z0-9_.@/-]{1,120}$/;
export const TARGET_NAME = /^[A-Za-z0-9_-]{1,60}$/;
export const CONFIGURATION_NAME = /^[A-Za-z0-9_.-]{1,60}$/;
export const STAGE_NAME = /^[a-z][a-z0-9._-]{0,79}$/;
export const READY_PATH = /^\/[\w.~%/-]*$/;
export const REMOTE_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/;
export const REMOTE_ENTRIES = ['remoteEntry.js', 'remoteEntry.mjs'];
export const PACKAGE_VERSION = /^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$/;
// No dot-segments, so the announced address is the one the server normalizes it to.
export const OUTPUT_PATH = /^\/(?!\.{1,2}(?:\/|$))(?!.*\/\.{1,2}(?:\/|$))(?!.*%2[eE])[A-Za-z0-9_.~%/-]{0,255}$/;
/** What the Runner sets for the server's process; the project's variables never replace it. */
export const PROTECTED_ENV = new Set(['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'XDG_CACHE_HOME', 'MR_MFE_GUARDIAN', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_PATH', 'NODE_TLS_REJECT_UNAUTHORIZED']);
