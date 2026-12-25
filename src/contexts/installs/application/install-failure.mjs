/** The code of a failed install: the cause's own when it has one. */
export const codeOf = error => /^[A-Z][A-Z0-9_]{2,100}$/.test(error?.code ?? '') ? error.code : 'INSTALL_FAILED';
