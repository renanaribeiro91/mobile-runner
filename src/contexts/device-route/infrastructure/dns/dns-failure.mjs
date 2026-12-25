import { askPublic, firstAddress, questionFor } from './dns-fallback.mjs';

const NOT_FOUND = /nome de host|hostname could not be found|ERR_NAME_NOT_RESOLVED|UnknownHost|Unable to resolve host/i;

export const publicAddress = async host => firstAddress(await askPublic(questionFor(host)));

/** Warning for a request that failed because the DNS this computer uses does not know a name that exists on the public internet; null otherwise. */
export async function dnsFailureWarning(event, resolvePublic = publicAddress) {
  if (event?.kind !== 'http' || event.failed !== true || !NOT_FOUND.test(String(event.errorText ?? ''))) return null;
  let host;
  try { host = new URL(event.url).hostname; } catch { return null; }
  const address = await resolvePublic(host);
  if (!address) return null;
  return { host, message: `O app não encontrou ${host} pela DNS que este computador usa agora, embora o nome exista na internet pública (${address}). O que depende dele não carrega. Tente em outra rede ou com a VPN desligada; se a rede ou a VPN é da empresa, peça à TI para liberar o nome. Para testar agora, aponte o nome para ${address} no arquivo hosts deste computador.` };
}
