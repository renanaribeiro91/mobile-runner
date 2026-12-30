export const POLL_MS = 2000;
// Nothing tells when an app opens its inspector, so it is looked for again, each time a little later (up to this many times `pollMs`) while it does not attach; a change of what is found (the app opened, its page appeared) goes back to `pollMs`.
export const BACKOFF_FACTOR = 2;
// An app that was open and closed is usually being reopened: what it prints while it starts is only recorded if the page is found as soon as it exists.
export const APPS_MS = 50;
export const RETURN_MS = 100;
export const LISTING_MS = 100;
export const COMMAND_TIMEOUT_MS = 5000;
export const FIRST = 'Registrando o console e a rede do app no iPhone.';
export const RECONNECTED = 'A conexão do Mac com o inspetor do iPhone caiu e voltou: o console e a rede do app voltaram a ser registrados.';
export const REOPENED = 'O app reiniciou: voltei a registrar o console e a rede dele.';
