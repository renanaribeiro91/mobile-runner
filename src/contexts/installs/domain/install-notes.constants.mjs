// @ts-check
/** What the person reads about an install that changed what was on the device, wherever it is told: the session, the install and the device's screen. */
export const APP_REINSTALLED = 'App reinstalado do zero (dados do app no aparelho apagados).';
export const STARTED_OVER = 'O app foi instalado de novo e abriu.';
export const STARTED_OVER_KEEPING = 'O app foi instalado por cima e abriu: você não permitiu apagar o que já estava no aparelho, e os dados dele ficaram.';
export const appKept = (/** @type {string} */ device, /** @type {string} */ kept) => `O app que já estava em ${device} ${kept === 'store' ? 'veio da loja' : 'não é uma versão de desenvolvimento'} e você não permitiu apagá-lo: o Runner instalou por cima e os dados dele foram mantidos.`;
