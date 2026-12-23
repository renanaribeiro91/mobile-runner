# Propriedades do arquivo

## Para que serve

**O que é:** todas as propriedades do `.mobile-runner.json`, uma por uma, com tipo, limite e exemplo.

**Quando usar:** quando você já sabe o que o arquivo faz ([Configurar o projeto](arquivo-do-projeto.md)) e precisa do detalhe de uma propriedade.

## Antes de começar

- O projeto cadastrado, com o arquivo criado ou o modelo aberto em **Configuração**.

## Passos

1. Ache a propriedade nas tabelas abaixo e escreva-a em **Projetos**, na aba **Configuração**. Resultado esperado: ao salvar, o Runner aceita ou mostra a linha, o campo e a correção.

### Lista completa

Só `schemaVersion` e `environments` são obrigatórias. Os tipos e limites abaixo são os que o Runner confere ao salvar e ao iniciar.

Raiz do arquivo:

| Propriedade | Tipo | Obrigatória | O que faz | Exemplo |
| --- | --- | --- | --- | --- |
| `schemaVersion` | número | Sim | Versão do formato. Sempre `3`. | `3` |
| `$schema` | texto | Não | Endereço do schema, para o editor de código validar e completar. O Runner ignora. | `"https://…/mobile-runner-project.schema.json"` |
| `node` | texto | Não | Versão do Node, só com números: `"22"`, `"22.11"` ou `"22.11.0"` (sem `v`, `^`, `>=` ou `x`). O Runner instala essa versão para uso próprio. Vence qualquer outro arquivo. | `"22"` |
| `install` | texto | Não | Nome de um script do `package.json` que instala as dependências no lugar da instalação pelo lockfile. | `"deps:install"` |
| `environments` | objeto | Sim | Os ambientes do projeto, de 1 a 32. | ver o exemplo completo |
| `variants` | objeto | Não | As variantes do app, de 1 a 16. | ver **Variantes** |
| `variables` | lista | Não | Nomes das variáveis que o app usa, até 256. | `[{ "name": "API_URL" }]` |
| `provides` | objeto | Não | O que este app oferece a outros projetos enquanto roda (um só). Exige `web` configurada em algum ambiente. | `{ "name": "remote:catalogo", "path": "/remoteEntry.js" }` |
| `requires` | lista | Não | Projetos que este app pode rodar do seu código, de 1 a 16; um item por projeto. | `[{ "name": "remote:catalogo", "variable": "MFE_CATALOGO_URL" }]` |

Sem `node`, o Runner usa a versão declarada em `.nvmrc`, `.node-version`, `engines.node` ou `volta.node` do `package.json`, `.tool-versions` ou na imagem Node do CI do projeto. Sem nenhuma delas, o projeto não é aceito.

Ambiente, em `environments.<id>`:

O `<id>` usa letras minúsculas, dígitos e `-`, começa por letra e tem até 31 caracteres. `web`, `android`, `ios` e `default` são reservados. Uma plataforma que o ambiente não escreve não roda: em **Nova sessão** ela aparece desabilitada, com o motivo.

| Propriedade | Tipo | Obrigatória | O que faz | Exemplo |
| --- | --- | --- | --- | --- |
| `name` | texto | Não | Nome mostrado na escolha do ambiente, de 1 a 60 caracteres. Sem ele, aparece o `<id>`. | `"Homologação"` |
| `web` | objeto | Não | O que rodar no navegador neste ambiente. | `{ "scripts": ["start"] }` |
| `android` | objeto | Não | O que rodar no Android neste ambiente. | `{ "scripts": ["build:hml", "cap:copy:android"] }` |
<!--mac-->
| `ios` | objeto | Não | O que rodar no iPhone e no simulador neste ambiente. | `{ "scripts": ["build:hml", "cap:copy:ios"] }` |
<!--/mac-->

Plataforma, em `web`, `android` e `ios`:

| Propriedade | Plataforma | Tipo | Padrão | O que faz | Exemplo |
| --- | --- | --- | --- | --- | --- |
| `scripts` | todas | lista de 1 a 16 nomes (obrigatória) | — | Scripts do `package.json`, em ordem. No `web`, o último é o servidor. | `["config:dsv", "start"]` |
| `port` | `web` | número de 1024 a 65535 | Porta do `angular.json` ou do script | Porta fixa do servidor. Ocupada, o plano mostra quem a usa e oferece **Parar sessão** ou **Encerrar processo**. | `4200` |
| `args` | `web` | lista de até 16 textos | — | Argumentos passados só ao último script. `${PORT}` e `${HOST}` recebem a porta e o endereço da sessão, e nenhuma outra `${…}` é aceita. Com `${PORT}`, o Runner escolhe uma porta livre. Em `android` e `ios`, `args` é recusado. | `["--port", "${PORT}"]` |
| `flavor` | `android` | texto | Flavor com o nome do ambiente | Flavor do Gradle que o Runner compila. Com vários candidatos e nenhum declarado, o plano pede a escolha. | `"hml"` |
<!--mac-->
| `scheme` | `ios` | texto | O único scheme compartilhado, ou `App` | Scheme do Xcode que o Runner compila. | `"App"` |
<!--/mac-->

Variável, em `variables[]`:

| Propriedade | Tipo | Obrigatória | Padrão | O que faz | Exemplo |
| --- | --- | --- | --- | --- | --- |
| `name` | texto | Sim | — | Maiúsculas, dígitos e `_`, começando por letra, de 2 a 81 caracteres. Cada nome aparece uma vez. Não pode começar com `MR_` nem `CI_` (o Runner entrega variáveis com esses prefixos) nem ser uma variável do sistema (`PATH`, `HOME`, `CI`, `NODE_OPTIONS` e parecidas). | `"API_URL"` |
| `environments` | lista de 1 ou mais | Não | Todos | Ambientes em que a variável vale. Cada um precisa estar em `environments`. | `["hml", "prd"]` |
| `variants` | lista de 1 ou mais | Não | Todas | Variantes em que a variável vale. Cada uma precisa estar em `variants`, então só serve em arquivo que tem `variants`. | `["pessoal"]` |
| `platforms` | lista de 1 ou mais | Não | Todas | Plataformas em que a variável vale: `web`, `android` ou `ios`. | `["android", "ios"]` |
| `optional` | `true` ou `false` | Não | `false` | `true` quando o app funciona sem ela. | `true` |

Onde a variável vale:

- Sem `environments`, `variants` e `platforms`, a variável vale em todo lugar.
- Cada lista que você escreve fecha o cerco. A variável vale só onde as listas se encontram: no ambiente, na variante e na plataforma ao mesmo tempo.
- O lugar onde elas se encontram precisa existir no arquivo, isto é, ter uma plataforma escrita. Se não existir nenhum, o Runner recusa o arquivo e diz qual variável está sem lugar.
- Variável sem valor no Runner não é enviada, não gera aviso e a sessão roda: vale o que o projeto já define. A aba **Variáveis** só lista a variável nos ambientes em que ela vale.

Exemplo: o Dynatrace só existe nos apps nativos, e o token da marca `pessoal` só serve para essa marca:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": { "dsv": { "name": "Desenvolvimento" }, "prd": { "name": "Produção" } },
  "variants": {
    "pessoal": {
      "name": "Loja",
      "environments": {
        "dsv": { "web": { "scripts": ["start:pessoal"] }, "android": { "scripts": ["build:pessoal:dsv", "cap:copy:android"] } },
        "prd": { "android": { "scripts": ["build:pessoal:prd", "cap:copy:android"] } }
      }
    },
    "corporativo": {
      "name": "Loja Empresas",
      "environments": { "dsv": { "web": { "scripts": ["start:corporativo"] } } }
    }
  },
  "variables": [
    { "name": "API_URL" },
    { "name": "DYNATRACE_APP_ID", "platforms": ["android", "ios"] },
    { "name": "TOKEN_PESSOAL", "variants": ["pessoal"], "environments": ["prd"] }
  ]
}
```

Neste arquivo:

- `API_URL` vale em tudo.
- `DYNATRACE_APP_ID` vale no Android da marca `pessoal`, em `dsv` e `prd`. O `ios` da lista não tem célula neste arquivo e não faz mal: basta uma plataforma da lista ter lugar.
- `TOKEN_PESSOAL` vale só na marca `pessoal`, em `prd`. Na marca `corporativo` e em `dsv` ela nem aparece como pendente.

Variantes, em `variants`:

Use `variants` quando o mesmo código gera apps diferentes, como duas marcas. Com variantes, as plataformas ficam só dentro de cada variante, por ambiente. Em `environments`, cada ambiente guarda apenas `name`. Declarar plataforma nos dois lugares recusa o arquivo.

| Propriedade | O que faz |
| --- | --- |
| `variants.<id>` | Uma variante. Mesmo formato de id dos ambientes, até 32 caracteres. |
| `variants.<id>.name` | Nome mostrado na escolha da variante, de 1 a 60 caracteres. |
| `variants.<id>.environments.<amb>` | Obrigatório. As plataformas desta variante neste ambiente (`web`, `android`, `ios`, como acima). O ambiente precisa existir em `environments`. |

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": { "dsv": { "name": "Desenvolvimento" }, "prd": { "name": "Produção" } },
  "variants": {
    "pessoal": {
      "name": "Loja",
      "environments": {
        "dsv": { "web": { "scripts": ["start:pessoal"], "args": ["--port", "${PORT}", "--host", "${HOST}"] } },
        "prd": { "android": { "scripts": ["build:pessoal:prd", "cap:copy:android"], "flavor": "pessoalPrd" } }
      }
    },
    "corporativo": {
      "name": "Loja Empresas",
      "environments": { "dsv": { "web": { "scripts": ["start:corporativo"] } } }
    }
  }
}
```

Projetos ligados, em `provides` e `requires`:

Use estas duas propriedades quando um app usa outro projeto: um microfrontend, uma API local ou outro servidor HTTP.

- O `name` é só um nome combinado entre os dois arquivos: o Runner liga os projetos porque os nomes são iguais.
- Por exemplo, o remote oferece `remote:catalogo` e o host pede `remote:catalogo`.

| Propriedade | Onde fica | Obrigatória | O que faz |
| --- | --- | --- | --- |
| `provides` | Projeto que oferece | Não | Um só por projeto: o que este projeto entrega enquanto roda. O endereço vem do servidor `web`, então o arquivo precisa ter `web` em algum ambiente. |
| `provides.name` | Projeto que oferece | Sim, se `provides` existe | Nome combinado, em minúsculas, com um `:` opcional, como `remote:catalogo`. O Runner liga quem pede o mesmo nome. |
| `provides.path` | Projeto que oferece | Sim, se `provides` existe | Caminho do arquivo de entrada, a partir do endereço do servidor, como `/remoteEntry.js`. Começa com `/`, sem `..`. O Runner o junta ao endereço entregue ao app. |
| `provides.label` | Projeto que oferece | Não | Nome mostrado na tela quando outro app liga este projeto, de 1 a 60 caracteres, como `Carrinho`. Sem ele, aparece o nome do projeto. |
| `requires` | Projeto que usa | Não | Lista de 1 a 16 itens, um para cada projeto que este app pode rodar do seu código. |
| `requires[].name` | Projeto que usa | Sim | O mesmo `name` do `provides` do outro projeto. Cada nome aparece uma vez. |
| `requires[].variable` | Projeto que usa | Sim | Nome da variável que recebe o endereço do outro projeto, em maiúsculas, como `MFE_CATALOGO_URL`. Cada variável aparece uma vez e não pode estar também em `variables`. O Runner a entrega à sessão quando a linha está ligada. |

Nenhuma outra propriedade é aceita dentro de `provides` e `requires`. Um host que usa dois remotes escreve um item de `requires` para cada um:

```json
{
  "schemaVersion": 3,
  "environments": { "dsv": { "name": "Desenvolvimento", "web": { "scripts": ["start"] } } },
  "requires": [
    { "name": "remote:catalogo", "variable": "MFE_CATALOGO_URL" },
    { "name": "remote:pagamentos", "variable": "MFE_PAGAMENTOS_URL" }
  ]
}
```

E cada remote declara o que oferece, no arquivo dele:

```json
{
  "schemaVersion": 3,
  "environments": { "dsv": { "name": "Desenvolvimento", "web": { "scripts": ["start"] } } },
  "provides": { "name": "remote:catalogo", "path": "/remoteEntry.js" }
}
```

Em **Nova sessão**, a seção **Projetos ligados** mostra uma linha com um seletor **Seu código** / **Endereço publicado** para cada item de `requires`:

- Ligada, a linha entrega ao app, na variável do item, o endereço `http://localhost:<porta><provides.path>`. Se o projeto já roda, o Runner reaproveita a sessão; se não, o inicia junto.
- Desligada, a variável não é entregue e o app usa o endereço de sempre.

O Runner não muda o código do app: o código que monta o app precisa ler a variável. O guia [Projetos ligados](projetos-ligados.md) explica o passo a passo, com exemplos de microfrontend e de API.

Ao gerar o modelo de um projeto com federation, o Runner já sugere `requires` com a variável `MFE_<NOME>_URL`. Confira os nomes antes de usar.

### Variáveis que o script recebe

Chegam como variáveis de ambiente dos scripts: `process.env.NOME` em Node, `$NOME` em shell. O código do app no navegador ou no aparelho só recebe o valor se um script do projeto o gravar num arquivo antes do build ([Como o valor chega ao app](ambientes.md#como-o-valor-chega-ao-app)).

| Variável | Valor |
| --- | --- |
| Cada `variables[].name` | O valor preenchido na aba **Variáveis**, no ambiente da sessão. Só as declaradas chegam. |
| Cada `requires[].variable` | O endereço do projeto ligado a esse item, quando a chave dele está ligada. |
| `MR_ENVIRONMENT`, `MR_VARIANT`, `MR_PLATFORM` | As escolhas da sessão. |
| `MR_PORT`, `MR_HOST`, `MR_PUBLIC_URL` | Porta, endereço e URL pública do servidor da sessão. |
| `MR_GIT_SHA`, `MR_GIT_REF`, `MR_SESSION_ID` | Commit, branch e sessão. Os equivalentes `CI_*` também chegam. |

## Se der errado

### Mensagens de erro do arquivo, com a correção

O editor mostra a linha, o caminho da propriedade e o que fazer. Exemplos reais:

| O que você escreveu | O que o editor diz | Correção |
| --- | --- | --- |
| `"porta": 4200` dentro de `web` | `Linha 5, "environments.dsv.web.porta": a propriedade "porta" não existe aqui. Remova-a ou use uma destas: scripts, port, args.` | Troque `porta` por `port`. |
| Uma vírgula a mais ou uma aspa faltando | `Linha 1: o arquivo não é um JSON válido. Confira vírgulas, aspas e chaves perto desta linha.` | Confira a linha indicada e a anterior. |
| `args` dentro de `android` | `Linha 1, "environments.dsv.android.args": a propriedade "args" não existe aqui. Remova-a ou use uma destas: scripts, flavor.` | Mova o `args` para o `web` ou apague-o. |
| `"${FOO}"` dentro de `args` | `Linha 1, "environments.dsv.web.args[1]": ${FOO} não é uma variável conhecida. Em args só valem ${PORT} e ${HOST}.` | Use `${PORT}` ou `${HOST}`. |

### Relacionados

- [Configurar o projeto](arquivo-do-projeto.md)
- [Exemplos de projetos](exemplos-de-projetos.md)
- [Projetos ligados](projetos-ligados.md)
