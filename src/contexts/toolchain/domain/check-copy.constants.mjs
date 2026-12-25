// @ts-check
export const DEPENDENCY_DOWNLOAD = 'Download das dependências (npm)';
export const PUBLIC_REGISTRY_HOSTS = new Set(['registry.npmjs.org', 'registry.yarnpkg.com', 'registry.npmmirror.com']);
/** @type {Record<string, string>} */
export const WHAT = {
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
export const GIB = 1024 ** 3;
export const CRITICAL_GIB = 3;
export const RECOMMENDED_GIB = 15;
