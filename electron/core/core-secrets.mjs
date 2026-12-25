// @ts-check
// Internal utility-process requests are handled before event forwarding.
export function handleCoreSecrets(message, { secrets, core }) {
  if (!['secrets.resolve', 'secrets.store'].includes(message?.channel) || typeof message.id !== 'string') return false;
  const { scope, key, value } = message.payload ?? {};
  void Promise.resolve().then(() => message.channel === 'secrets.resolve'
    ? secrets.get(scope, key) : secrets.set(scope, key, value).then(() => undefined)).then(
    value => core.postMessage({ channel: 'secrets.result', id: message.id, ok: true, value }),
    error => core.postMessage({ channel: 'secrets.result', id: message.id, ok: false, error: { code: error.code === 'SECRET_STORAGE_UNAVAILABLE' ? error.code : 'CONFIG_INVALID' } }),
  );
  return true;
}
