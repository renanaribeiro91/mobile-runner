# Referência: Arquivo do projeto (`.mobile-runner.json`)

Arquivo na raiz do app (ou da pasta do `package.json`, em monorepo) que diz ao Runner **o que rodar em cada ambiente e plataforma**. O que está escrito é o que roda: não há padrão escondido nem regra por nome.

- Passo a passo: [Configurar o projeto](../guias/projetos/arquivo-do-projeto.md).
- Por que o arquivo é assim: [Contrato do projeto (AD-15)](../arquitetura/contrato-do-projeto.md).
- Schema: `src/contracts/schemas/mobile-runner-project.schema.json`.

O formato é fechado (`schemaVersion` 3): propriedade desconhecida é erro, e a mensagem diz a linha, a propriedade e a correção.

O Runner lê o arquivo da **versão escolhida**: o commit da branch ou, com **Desenvolver** (Live Reload), o arquivo que está na pasta agora. Por isso um arquivo salvo e ainda não commitado já roda com Live Reload.

## Propriedades

Exemplo mínimo, válido no formato 3:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dev": { "name": "Desenvolvimento", "web": { "scripts": ["start"], "port": 4200 } },
    "prod": { "name": "Produção", "android": { "scripts": ["build:prod"], "flavor": "producao" } }
  },
  "variables": [{ "name": "API_KEY", "environments": ["prod"] }]
}
```

Só `schemaVersion` e `environments` são obrigatórias.

| Propriedade | Papel | Obrigatória | Exemplo |
| --- | --- | --- | --- |
| `schemaVersion` | Versão do formato. Sempre `3`. | Sim | `"schemaVersion": 3` |
| `$schema` | Endereço do schema, para o editor validar e completar. | Não | `"$schema": "<endereço do schema>"` |
| `node` | Versão do Node: major (`"22"`), major.minor (`"22.11"`) ou exata (`"22.11.0"`), sem `v`, `>=`, `^` nem `x`. Vence `.nvmrc` e `engines.node`. O Runner instala o Node declarado. | Não | `"node": "22"` |
| `install` | Nome de um script do `package.json` que instala as dependências. Sem ele, o Runner instala pelo lockfile. | Não | `"install": "install:ci"` |
| `environments` | Os ambientes do projeto, de 1 a 32. | Sim | `"environments": { … }` |
| `environments.<id>` | Um ambiente. Letras minúsculas, dígitos e `-`, começando por letra, até 31 caracteres. Não use `web`, `android`, `ios` nem `default`. | Sim, ao menos um | `"dev": { … }` |
| `environments.<id>.name` | Nome exibido para quem escolhe o ambiente (até 60 caracteres). | Não | `"name": "Desenvolvimento"` |
| `environments.<id>.web`, `.android`, `.ios` | Os scripts de cada plataforma neste ambiente. Só vale sem `variants`. | Não | Ver [Plataformas](#o-que-rodar-em-cada-plataforma). |
| `variants` | Variantes do app, como marcas (de 1 a 16). Com variantes, as plataformas ficam só aqui. | Não | `"azul": { … }` |
| `variants.<id>` | Uma variante. Mesmo formato de id dos ambientes, até 32 caracteres. | Sim, se `variants` existe | `"azul": { "name": "Marca azul", "environments": { … } }` |
| `variants.<id>.name` | Nome exibido para quem escolhe a variante (até 60 caracteres). | Não | `"name": "Marca azul"` |
| `variants.<id>.environments.<amb>` | As plataformas desta variante neste ambiente. O ambiente precisa existir em `environments`. Ambiente sem entrada não oferece nada. | Sim, por variante | `"dev": { "web": { … } }` |
| `variables` | Nomes das variáveis que o app precisa (até 256). Os valores ficam no cofre do Runner. | Não | `[{ "name": "API_KEY" }]` |
| `variables[].name` | Maiúsculas, dígitos e `_`, de 2 a 81 caracteres, começando por letra. Não pode começar com `MR_` nem `CI_`, nem ser nome do sistema (`PATH`, `HOME`...). | Sim | `"name": "MAPS_KEY"` |
| `variables[].environments` | Ambientes em que a variável vale. Padrão: todos. | Não | `"environments": ["prod"]` |
| `variables[].variants` | Variantes em que a variável vale. Padrão: todas. Só em arquivo que tem `variants`. | Não | `"variants": ["pessoal"]` |
| `variables[].platforms` | Plataformas em que a variável vale (`web`, `android`, `ios`). Padrão: todas. | Não | `"platforms": ["android", "ios"]` |
| `variables[].optional` | `true`: o app funciona sem a variável. | Não | `"optional": true` |
| `provides` | O endereço que este app oferece a outros projetos enquanto roda. Exige `web` em algum ambiente. | Não | `{ "name": "remote:catalogo", "path": "/remoteEntry.js" }` |
| `provides.name` | Nome que outros projetos usam em `requires`. Minúsculas, com `:` opcional. | Sim, se `provides` existe | `"remote:catalogo"` |
| `provides.label` | Nome que aparece na tela quando outro app liga este projeto. Sem ele, a tela mostra o nome do projeto. | Não | `"Carrinho"` |
| `provides.path` | Caminho a partir do endereço do servidor. | Sim, se `provides` existe | `"/remoteEntry.js"` |
| `requires` | De 1 a 16 projetos que este pode usar rodando local, vários ao mesmo tempo. | Não | `[{ "name": "remote:catalogo", "variable": "CATALOGO_URL" }]` |
| `requires[].name` | Nome oferecido por outro projeto em `provides`. | Sim | `"remote:catalogo"` |
| `requires[].variable` | Variável que recebe o endereço do provedor. Maiúsculas, até 63 caracteres. Não pode estar também em `variables`. | Sim | `"CATALOGO_URL"` |

Nunca coloque valores de segredo, tokens ou caminhos da sua máquina no arquivo: ele é versionado.

## O que rodar em cada plataforma

Cada plataforma é um objeto com `scripts`: os **nomes de scripts do `package.json`** da versão, de 1 a 16, em ordem. Cada um só começa depois que o anterior termina com sucesso.

| Plataforma | Propriedades | O que o Runner faz |
| --- | --- | --- |
| `web` | `scripts`, `port`, `args` | Roda os scripts em ordem. O **último** é o servidor e fica rodando. Também é o servidor do Live Reload no aparelho. |
| `android` | `scripts`, `flavor` | Roda os scripts de preparação (por exemplo, o build Web e `cap copy`), depois compila em depuração, instala e abre. |
| `ios` | `scripts`, `scheme` | Igual ao Android, com o Xcode. |

- `port` (Web): de 1024 a 65535. Sem ela, vale a porta detectada no `angular.json` ou no script de início.
- `args` (Web): até 16 argumentos, de até 512 caracteres cada, passados ao último script; um argumento com espaço continua sendo um só (`"Meu App"`). `${PORT}` e `${HOST}` recebem a porta e o endereço da sessão; nenhuma outra variável é aceita. Sem `${PORT}`, a porta é **fixa**: com ela ocupada, o plano bloqueia, mostra quem a usa e oferece **Parar sessão** ou **Encerrar processo**. Com `${PORT}`, o Runner procura a próxima porta livre.
- `flavor` (Android): padrão, o flavor de mesmo nome do ambiente. Com vários candidatos e nenhum escolhido, o plano pede a escolha.
- `scheme` (iOS): padrão, o único scheme compartilhado, ou `App`.

Os scripts rodam como `npm run <script>`, **sem shell**, na cópia isolada do projeto. Para encadear comandos, escreva-os dentro do script no `package.json`. Um script que a versão não tem bloqueia o plano, com o nome que falta.

Combinação de ambiente, variante e plataforma sem escrita não roda: a tela mostra a plataforma desabilitada com o motivo, e o plano bloqueia com `PROJECT_PLATFORM_NOT_CONFIGURED`.

## Variantes

Com `variants`, as plataformas ficam só dentro delas, por variante e ambiente. Em `environments`, cada ambiente guarda apenas `name`. Declarar plataforma nos dois lugares recusa o arquivo.

Um ambiente declarado em `variants.<id>.environments` precisa existir em `environments`. A tela mostra a variante escolhida em **Nova sessão**, e a combinação sem plataforma aparece desabilitada.

## Projetos ligados: `provides` e `requires`

Um projeto declara o que oferece em `provides`; outro declara o que pode usar em `requires`, com a variável que recebe o endereço. Os nomes são livres: o Runner só compara.

- O `name` de `requires` tem de ser igual ao `name` de `provides` do outro projeto.
- **Nova sessão** mostra **Projetos ligados**, uma linha com chave para cada item de `requires`. O Runner oferece os projetos cadastrados cujo `provides.name` é igual, estejam rodando ou não.
- Chave ligada: o Runner reaproveita a sessão do projeto em execução, seja qual for a versão, ou o inicia como sessão própria, e entrega o endereço na variável do item. Desligada: nada é entregue e o app usa o endereço dele.
- Cada item é servido por um projeto. Dois projetos para o mesmo item são recusados com `REMOTE_LINK_DUPLICATE`.
- Um plano que aponta para um projeto que não serve ao app é recusado com `REMOTE_LINK_UNVERIFIED`; um projeto sem um único ambiente `web` é recusado com `REMOTE_LINK_PROVIDER_ENVIRONMENT`; um projeto que não sobe faz o app falhar com `LINKED_PROVIDER_FAILED`.
- Parar o app não para o projeto ligado sem perguntar: a confirmação oferece parar junto só o que o app iniciou e que nenhum outro usa.
- Num app nativo, o Runner abre uma ponte para cada ligação e as fecha ao parar a sessão.

Passo a passo: [Projetos ligados](../guias/projetos/projetos-ligados.md).

## Variáveis

O arquivo lista só os nomes. Os valores ficam no cofre do Runner, **por ambiente**, e são preenchidos na aba **Variáveis** do projeto (à mão ou com **Importar de arquivo**). `environments`, `variants` e `platforms` limitam onde a variável vale: ela vale onde as três listas se encontram, e esse lugar precisa ter uma plataforma escrita no arquivo. `optional` diz que o app funciona sem ela. O aviso de variável obrigatória vazia aparece só onde ela vale.

**O que o Runner entrega:** cada variável com valor chega aos scripts do projeto (instalação, build e servidor) como **variável de ambiente** do processo, igual a um segredo de CI: cada script lê do jeito da sua linguagem (`process.env.NOME` no Node, `$NOME` num script shell, `System.getenv("NOME")` no Gradle). Não depende de arquivo `.env`. Variável sem valor não é enviada. O Runner não grava esses valores em arquivo nenhum: não mexe em `environment.ts`, enum, `.env` nem `capacitor.config`. Quem lê a variável e grava onde o app precisa é o script do projeto (por exemplo, um `set-env` que escreve o `environment.ts`, ou um `entrypoint.sh` que preenche um `config.json` a partir de um modelo). Se o script também carrega valores de um arquivo próprio (um `.env.local` com `override`, um YAML de valores locais) por cima do ambiente, vale o que o script decidir.

## Variáveis que o seu script recebe

| Variável | Valor |
| --- | --- |
| `MR_ENVIRONMENT`, `MR_PLATFORM`, `MR_VARIANT` | Escolhas da sessão. |
| `MR_PORT`, `MR_HOST`, `MR_PUBLIC_URL` | Onde o servidor Web escuta e como é alcançado. |
| `MR_GIT_SHA`, `MR_GIT_REF`, `MR_SESSION_ID` | Commit, branch e sessão. Os equivalentes `CI_*` também chegam. |
| `variable` de cada `requires` ligado | O endereço da sessão do provedor, ajustado para o destino quando aplicável. |
| `variables[].name` | Valores do cofre do Runner, por ambiente. Só as declaradas chegam; o `.env` da pasta não é lido ao iniciar; para trazer valores de um `.env`, use **Importar de arquivo**. |

## Node e instalação de dependências

**Versão do Node:** uma regra só, igual no cadastro, no plano e no início da sessão: `node` do arquivo > `.nvmrc` ou `.node-version` > `engines.node` do `package.json`. Sem nenhuma das três, o cadastro recusa o projeto com `NODE_VERSION_UNDECLARED`.

**Instalação:** sem `install`, o Runner usa o gerenciador do lockfile (npm, yarn clássico, yarn Berry ou pnpm), com instalação fiel ao lockfile e sem scripts, também em workspaces. O resultado fica em cache entre sessões.

Limites:

- O `.npmrc` do repositório não é copiado para a instalação. O Runner gera o dele, com o registro npm de **Ajustes**.
- Yarn Berry com `yarnPath` ou plugins em `.yarn/` não é suportado. Sem `packageManager` no `package.json`, o Berry é recusado.
- bun não é suportado.

## Salvar pela tela ou pela CLI

O arquivo pode ser escrito à mão ou montado na aba **Configuração**; os dois produzem o mesmo arquivo. Não existe configuração guardada só no Runner.

**Salvar no projeto** grava `.mobile-runner.json` na pasta do projeto, formatado, só quando a versão é a branch em que a pasta está. As outras versões aparecem só para leitura. Commit e push são seus.

`mobile-runner repos contract --repo <id>` mostra o arquivo da versão, os scripts do `package.json` e o que cada ambiente configura.

## Erros

A tela e o plano mostram o problema com a linha e a propriedade, por exemplo: `Linha 12, "environments.dev.web.command": a propriedade "command" não existe aqui. Remova-a ou use uma destas: scripts, port, args.`

| Código | Causa | O que fazer |
| --- | --- | --- |
| `PROJECT_CONTRACT_INVALID` | JSON inválido, fora do schema, `${NOME}` fora de `${PORT}` e `${HOST}`, plataforma em `environments` com `variants`, ambiente ou variante não declarados, nome reservado (`MR_*`, `CI_*`, sistema), escopo de variável sem plataforma escrita, `provides` sem `web`. | Corrija a linha indicada e salve. |
| `PIPELINE_SCRIPT_MISSING` | Um script do arquivo não existe no `package.json` da versão. | Escolha um script que exista. |
| `PROJECT_PLATFORM_NOT_CONFIGURED` | A combinação de ambiente, variante e plataforma não está escrita. | Escolha outra combinação ou escreva-a no arquivo. |
| `PROJECT_CONTRACT_NOT_EDITABLE` | Salvar numa versão que não é a branch em que a pasta está. | Troque a branch na pasta, ou escolha a versão atual. |
| `REMOTE_LINK_UNVERIFIED` | Ligação com um projeto não cadastrado ou que não confere com o `requires`. | Confira os `name` dos dois arquivos e o cadastro. |
| `REMOTE_LINK_DUPLICATE` | Dois projetos ligados atendem o mesmo item de `requires`. | Deixe só um ligado para cada `name`. |
| `REMOTE_LINK_PROVIDER_ENVIRONMENT` | O projeto ligado tem mais de um ambiente `web`, ou nenhum. | Deixe um ambiente com `web` no arquivo dele. |
| `LINKED_PROVIDER_FAILED` | O projeto ligado não subiu. | Veja o log da sessão dele. |
| `LINK_SWITCH_BUSY` | Outra troca de ligação do mesmo app em andamento. | Espere terminar. |
| `LINK_SWITCH_UNAVAILABLE` | O app não tem servidor do Runner para reiniciar. | Inicie a sessão de novo com a ligação desejada. |
| `LINK_SWITCH_FAILED` | O servidor do app não voltou ao trocar a ligação. | Veja a causa no log da sessão. |
| `LINKED_PROVIDER_IN_USE` | Parar junto um projeto que outro app ainda usa. | Pare o outro app antes, ou deixe o projeto rodando. |
| `NODE_VERSION_UNDECLARED` | Nenhuma versão de Node declarada. | Adicione `"node": "22"` no arquivo ou um `.nvmrc`. |
| `PROJECT_WEB_UNSUPPORTED` | O app não tem os alvos `serve` e `build` (Angular/Ionic) para rodar na Web. | Confira o app escolhido e o `angular.json`. |
| `PACKAGE_LAYOUT_UNSUPPORTED` | bun, workspace fora do padrão, membro ausente ou lockfiles em conflito. A CLI traz `details.reason`. | Siga a correção da mensagem. |
| `YARN_CONFIG_INVALID` | `.yarnrc.yml` inválido. | Corrija o arquivo no repositório do app. |
| `ADAPTER_NOT_INSTALLED` | Pasta que não é repositório Git, app não encontrado ou nome de pacote vazio. | Confira a pasta e o app escolhido. |
