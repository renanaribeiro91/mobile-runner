// @ts-check
/** Product wording shared by the plan, the doctor and the guides: one name and one line of "what it is" per check. */

export const DEPENDENCY_DOWNLOAD = 'Download das dependências (npm)';

/** @param {string} [host] the registry host read from the project's .npmrc */
export const registryWhat = host => `O Runner baixa as dependências do projeto do registro npm configurado${host ? ` (${host})` : ''}.`;

const PUBLIC_REGISTRY_HOSTS = new Set(['registry.npmjs.org', 'registry.yarnpkg.com', 'registry.npmmirror.com']);
/** @param {string} host */
export const isPublicRegistryHost = host => PUBLIC_REGISTRY_HOSTS.has(host.toLowerCase().replace(/:\d+$/, ''));

/**
 * What to say when a registry did not answer: a public one is the internet's (or the proxy's) problem; only a private one can be a network the person has to join.
 * @param {string} [host] the registry host; without it the text covers both
 * @param {{ httpStatus?: string }} [result] what the check saw: a server that answered with an error is there, whatever the network
 */
export function registryFailure(host, { httpStatus } = {}) {
  if (httpStatus) return { message: `${host ?? 'O registro npm'} respondeu com erro (${httpStatus}).`, action: 'O problema está no servidor, não neste computador: verifique de novo em alguns minutos.' };
  if (host && isPublicRegistryHost(host)) return { message: `Sem resposta de ${host}. Confira a conexão com a internet (e o proxy, se houver).`, action: 'Confira a conexão com a internet (e o proxy, se houver) e verifique de novo.' };
  return { message: `${host ?? 'O registro npm'} não respondeu. Se ele fica numa rede privada (da empresa, por VPN), conecte-se a ela; senão confira a internet.`, action: 'Conecte-se à rede privada (por VPN, se for o caso), ou confira a internet, e verifique de novo.' };
}

/** @type {Record<string, string>} */
const WHAT = {
  branch: 'A versão do código do projeto que o Runner vai rodar.',
  node: 'A versão do Node que o projeto pede para instalar e rodar.',
  config: 'As variáveis do projeto neste ambiente.',
  stage: 'Como o projeto sobe neste ambiente: os passos e o comando de início.',
  workspace: 'As dependências do commit escolhido, que o Runner baixa antes de rodar o app.',
  remote: 'Os outros projetos que este app usa e o endereço de cada um.',
  platform: 'Onde o app vai rodar: navegador, emulador ou aparelho.',
  disk: 'O espaço livre que o Runner usa para dependências e builds.',
  port: 'A porta do servidor local que entrega o app.',
};

/** @param {string} id @param {string | undefined} [registryHost] */
export const whatOf = (id, registryHost) => id === 'registry' ? registryWhat(registryHost) : WHAT[id];

export const GIB = 1024 ** 3;
const CRITICAL_GIB = 3, RECOMMENDED_GIB = 15;
/** @param {number} bytes */
export const gibText = bytes => (bytes / GIB).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

/**
 * The one verdict on free disk, for the doctor and the plan: blocked under 3 GB, a warning under what the build needs
 * (native) or under 15 GB, ready otherwise. The message always carries the real figure.
 * @param {number} freeBytes @param {{ nativeMinimumGib?: number, build?: string, freedText?: string }} [options]
 */
export function diskVerdict(freeBytes, { nativeMinimumGib, build = '', freedText = '' } = {}) {
  const free = gibText(freeBytes);
  if (freeBytes < CRITICAL_GIB * GIB) return { status: 'blocked', code: 'DISK_SPACE_CRITICAL', message: `Há só ${free} GB livres no disco, menos que o mínimo de ${CRITICAL_GIB} GB.${freedText} Libere espaço em Ajustes.` };
  if (nativeMinimumGib && freeBytes < nativeMinimumGib * GIB) return { status: 'warn', code: 'DISK_BUDGET_INSUFFICIENT', message: `Há ${free} GB livres e o build ${build} costuma precisar de ${nativeMinimumGib} GB: ele pode parar no meio.${freedText} Em Ajustes, Liberar espaço remove o que pode ser refeito.` };
  if (freeBytes < RECOMMENDED_GIB * GIB) return { status: 'warn', code: 'DISK_LOW', message: `${free} GB livres; recomendado ${RECOMMENDED_GIB} GB.${freedText} Em Ajustes, Liberar espaço remove o que pode ser refeito.` };
  return { status: 'ok', message: `${free} GB livres.` };
}
