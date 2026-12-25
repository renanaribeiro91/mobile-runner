// @ts-check
/** What the control asks of the device around a touch, besides the operations a person can ask for. */
export const HELPERS = ['dismissKeyboard', 'clearOfBanner'];
/** What stops the agent of the phone from being signed or trusted: only these send the session to the iPhone Mirroring. A locked phone or a cable out is the same for both ways, so it is reported, not worked around. */
export const FALLBACK_CODES = new Set(['WDA_NO_SIGNING_TEAM', 'WDA_SIGNING_FAILED', 'WDA_BUILD_FAILED', 'IOS_DEVELOPER_APP_UNTRUSTED']);
/** How long a session on the Mirroring waits before asking the agent of the phone to start again (a signing or trust problem the person has fixed meanwhile). */
export const RETRY_NATIVE_MS = 5 * 60 * 1000;
export const NO_PAGE = 'Sem o agente do iOS a página da WebView não entra na árvore: só o texto que aparece na tela (lido da imagem).';
