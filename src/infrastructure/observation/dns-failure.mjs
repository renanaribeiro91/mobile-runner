import { Resolver } from 'node:dns/promises';

const NOT_FOUND = /nome de host|hostname could not be found|ERR_NAME_NOT_RESOLVED|UnknownHost|Unable to resolve host/i;

export const publicAddress = async host => {
  const resolver = new Resolver({ timeout: 3000, tries: 1 });
  resolver.setServers(['1.1.1.1', '8.8.8.8']);
  return (await resolver.resolve4(host).catch(() => []))[0];
};

/** Warning for a request that failed because the DNS this Mac uses does not know a name that exists on the public internet; null otherwise. */
export async function dnsFailureWarning(event, resolvePublic = publicAddress) {
  if (event?.kind !== 'http' || event.failed !== true || !NOT_FOUND.test(String(event.errorText ?? ''))) return null;
  let host;
  try { host = new URL(event.url).hostname; } catch { return null; }
  const address = await resolvePublic(host);
  if (!address) return null;
  return { host, message: `O app não encontrou ${host} pela DNS deste computador (a DNS da VPN ou da rede não conhece o nome), embora ele exista na internet pública (${address}). Parte do app não carrega. Peça à TI para liberar o nome na DNS da VPN; para testar agora, aponte o nome para ${address} em /etc/hosts.` };
}
