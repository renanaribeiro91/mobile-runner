// @ts-check
/** The only form an error crosses to the screen in: a code the catalog explains and what may complete it. */
export const ipcError = (code, prerequisites = [], problem, reason, cause) => new Error(JSON.stringify({ code, prerequisites, ...(typeof problem === 'string' ? { problem: problem.slice(0, 600) } : {}), ...(typeof reason === 'string' ? { reason: reason.slice(0, 300) } : {}), ...(typeof cause === 'string' ? { cause: cause.slice(0, 300) } : {}) }));

const isEnvelope = (/** @type {any} */ error) => {
  try { const envelope = JSON.parse(error?.message); return typeof envelope.code === 'string' && Array.isArray(envelope.prerequisites); } catch { return false; }
};

/** @param {any} error Any other error becomes its code when the message is one, never its internals. */
export const asIpcError = error => isEnvelope(error) ? error : ipcError(/^[A-Z][A-Z0-9_]{2,79}$/.test(error?.message ?? '') ? error.message : 'CORE_FAILURE');
