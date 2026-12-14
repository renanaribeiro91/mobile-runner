# Configurar o projeto

## Para que serve

**O que é:** o arquivo `.mobile-runner.json`, na raiz do app, que diz ao Runner o que rodar em cada ambiente e plataforma.

**Quando usar:** ao configurar um projeto pela primeira vez, ao criar um ambiente novo, ou ao ligar uma variável ou um projeto.

O `.mobile-runner.json` é o combinado entre o projeto e o Runner. Ele diz o que rodar em cada ambiente e plataforma. O Runner cuida do como: cópia do código, Node, dependências, compilação nativa, aparelho, instalação do app, logs e evidências.

O arquivo é fechado. Cada propriedade tem um papel definido, nenhuma propriedade fora deste guia é aceita e nada roda além do que está escrito. Não existe padrão escondido nem regra por nome de script.

| Você escreve no arquivo | O Runner faz sozinho |
| --- | --- |
| Os ambientes e, se houver, as variantes | Copia o código da versão escolhida para uma pasta isolada |
| Por plataforma, os scripts do `package.json` que preparam o app | Instala o Node pedido e as dependências do lockfile |
| `port` e `args` (Navegador) e `flavor` (Android), quando precisa | Compila o app nativo em modo de depuração, liga o emulador, instala e abre |
<!--mac-->
| `scheme` (iPhone), quando precisa | Liga o simulador, instala e abre o app no iPhone |
<!--/mac-->
| Os nomes das variáveis | Entrega os valores das variáveis aos scripts, escolhe a porta, guarda logs e evidências |

Algumas palavras do arquivo, em linguagem simples:

- Ambiente é um cenário de uso, como desenvolvimento ou produção.
- Variante é uma versão do mesmo código com outra marca.
- Script é um comando com nome no `package.json`, como `build:dsv`.
- Flavor é a variante de build do Android, definida no Gradle.
<!--mac-->
- Scheme é a configuração de build do iPhone, definida no Xcode.
<!--/mac-->
- Capacitor é a ferramenta que empacota o app web dentro do app nativo.

### Casos completos

Cinco projetos inteiros, com o arquivo comentado campo a campo, estão em [Exemplos de projetos](exemplos-de-projetos.md).

## Antes de começar

- Tenha o projeto cadastrado ([Cadastrar projeto](cadastrar-projeto.md)).
- Os scripts citados no arquivo precisam existir no `package.json` da versão escolhida.
- Valores de variáveis, tokens e caminhos da sua máquina não vão no arquivo. Ele é versionado e traz só nomes.

## Passos

### 1. Criar o arquivo

1. Abra **Projetos**, clique no projeto e vá para **Configuração**. Resultado esperado: o editor mostra o `.mobile-runner.json` da **Versão** escolhida. Sem arquivo, mostra um **Modelo para começar**, montado com o que o Runner achou no projeto: o script de início, os ambientes, os nomes de variáveis do `.env.example` e a versão do Node. Ele é só um ponto de partida: confira scripts e ambientes.
2. Escreva o arquivo seguindo as seções abaixo e clique em **Salvar no projeto** (ou **Criar configuração**, se o arquivo ainda não existe). Resultado esperado: o arquivo é gravado na raiz do app, ou na pasta do `package.json` em monorepo, com as propriedades numa ordem fixa. Erro de sintaxe mostra a linha e a coluna. Propriedade recusada mostra o campo e a correção, e nada é salvo.
3. Faça o commit. Resultado esperado: as sessões de **Testar uma branch** passam a usar o arquivo. Para testar antes do commit, use **Desenvolver**, que lê o arquivo da pasta.

O editor só salva quando a **Versão** escolhida é a branch em que a pasta do projeto está. Nas outras versões ele fica só para leitura.

O menor arquivo que o Runner aceita tem a versão do formato e um ambiente com a plataforma web:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": {
      "name": "Desenvolvimento",
      "web": { "scripts": ["start"] }
    }
  }
}
```

Para ler o arquivo, saiba o básico de JSON, o formato do texto:

| Peça | Como se escreve | Exemplo |
| --- | --- | --- |
| Texto | Entre aspas duplas. | `"Desenvolvimento"` |
| Número | Sem aspas. | `4200` |
| Lista | Entre colchetes, com itens separados por vírgula. | `["config:dsv", "start"]` |
| Objeto | Entre chaves, com pares `"nome": valor` separados por vírgula. | `{ "scripts": ["start"] }` |

Não há vírgula depois do último item de uma lista ou de um objeto.

### 2. Exemplo completo

Um app Ionic com Capacitor, com três ambientes e as plataformas que cada um oferece:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": {
      "name": "Desenvolvimento",
      "web": { "scripts": ["config:dsv", "start"], "args": ["--port", "${PORT}", "--host", "${HOST}"] },
      "android": { "scripts": ["config:dsv", "build:dsv", "cap:copy:android"], "flavor": "dsv" },
      "ios": { "scripts": ["config:dsv", "build:dsv", "cap:copy:ios"], "scheme": "App" }
    },
    "hml": {
      "name": "Homologação",
      "web": { "scripts": ["config:hml", "start"], "port": 4200 },
      "android": { "scripts": ["config:hml", "build:hml", "cap:copy:android"], "flavor": "hml" }
    },
    "prd": {
      "name": "Produção",
      "android": { "scripts": ["config:prd", "build:prd", "cap:copy:android"], "flavor": "prd" }
    }
  },
  "variables": [
    { "name": "API_URL" },
    { "name": "AUTH_CLIENT_ID" },
    { "name": "SENTRY_DSN", "environments": ["hml", "prd"], "optional": true }
  ]
}
```

Os scripts correspondentes no `package.json`:

```
"config:dsv": "node scripts/env.js dsv",
"start": "ng serve",
"build:dsv": "ng build --configuration dsv",
"cap:copy:android": "cap copy android",
"cap:copy:ios": "cap copy ios"
```

### 3. Escrever os scripts de cada plataforma

Cada script roda como `npm run <nome>`, na ordem escrita, na cópia isolada do projeto. Um script só começa quando o anterior termina com sucesso. O primeiro que falha para a sessão, e o log diz qual foi.

Navegador (`web`):

- O Runner roda os scripts em ordem.
- O último script é o servidor. Ele fica no ar, recebe `args` e é a página que o Runner abre.
- O Runner espera o servidor responder e acompanha o processo até você parar a sessão.
- Os scripts anteriores ao último são preparação e precisam terminar.

Android (`android`):

- O Runner roda os seus scripts em ordem. Eles deixam o projeto nativo pronto: gerar o build web e copiar para o Capacitor com `cap copy` ou `cap sync`.
- Depois do último script, o Runner compila com o Gradle do próprio projeto, em depuração: `assemble<Flavor>Debug`, ou `assembleDebug` quando o app não tem flavors.
- Ele usa o Java que o projeto pede, liga o emulador se preciso, instala o app e o abre.

<!--mac-->
iPhone e simulador (`ios`):

- O Runner roda os seus scripts em ordem, com o mesmo papel do Android: build web e `cap copy` ou `cap sync`.
- Se o projeto tem `Podfile` e os Pods não estão instalados, ele instala os Pods.
- Compila com o Xcode, em depuração, com o `scheme` declarado. No simulador não assina o app. No iPhone usa o perfil de desenvolvimento que o seu Xcode já tem.
- Liga o simulador se preciso, instala o app e o abre.

<!--/mac-->
No Live Reload nativo:

- Depois dos seus scripts, o Runner aponta o app para o servidor do Navegador da mesma variante e do mesmo ambiente. Por isso eles precisam ter `web`, e os scripts nativos precisam terminar com `cap copy` ou `cap sync`.
- Sem `web` ali, o app é instalado empacotado e o plano avisa.
- Com o arquivo no projeto, o Runner nunca roda um script que o arquivo não escreveu: não existe `npm run start` escondido.

O que colocar e o que não colocar nos scripts:

| Não coloque | Por quê | Faça assim |
| --- | --- | --- |
| `npm install`, `npm ci`, `yarn` | O Runner já instala as dependências pelo lockfile, com cache | Nada. Se o projeto precisa de uma instalação própria, declare `install` |
| `cap run`, `cap open`, comandos de compilação nativa como `assembleDebug`, instalar no aparelho | A compilação, a instalação e a abertura do app são do Runner | Termine os scripts nativos em `cap copy` ou `cap sync` |
| Servidor (`start`, `ng serve`, `ionic serve`) em `android` ou `ios` | A plataforma nativa espera cada script terminar, e um servidor nunca termina | Servidor só como último script de `web` |
| Porta fixa dentro do script (`--port 4200`) | Duas sessões disputam a mesma porta | `args` com `${PORT}` e `${HOST}`, ou `port` se a porta precisa ser fixa |
| Um comando no lugar do nome (`ng build && cap copy`) | `scripts` aceita só nomes de scripts do `package.json`, e eles rodam sem shell | Crie o script no `package.json` com os comandos encadeados e use o nome dele |
| Valores de variáveis e segredos | O arquivo é versionado | Declare o nome em `variables` e preencha na aba **Variáveis** |

O ambiente em que os scripts rodam:

- A instalação padrão das dependências roda sem os scripts de ciclo de vida do pacote, como `postinstall` e `prepare`. Se o projeto depende deles, coloque o comando como primeiro script da plataforma ou declare `install`.
- Os scripts recebem `CI=true`, como num servidor de integração contínua.
- O `.env` e o `.env.local` da pasta não entram na cópia. As variáveis chegam pelo Runner, como mostra a tabela **Variáveis que o script recebe**, no fim dos passos.

### 4. Preencher as variáveis e rodar

1. Na aba **Variáveis**, escolha o ambiente e preencha cada valor, ou use **Importar .env**. Resultado esperado: as variáveis ficam **Preenchida**.
2. Em **Nova sessão**, escolha projeto, plataforma, o que você quer fazer, ambiente e variante (se houver), e clique em **Iniciar sessão**. Resultado esperado: o Runner confere a seleção com o arquivo da versão, mostra os avisos e abre **Sessões** com a sessão rodando.

### Referência das propriedades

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
| `optional` | `true` ou `false` | Não | `false` | `true` quando o app funciona sem ela: vazia, nunca gera aviso. | `true` |

Onde a variável vale:

- Sem `environments`, `variants` e `platforms`, a variável vale em todo lugar.
- Cada lista que você escreve fecha o cerco. A variável vale só onde as listas se encontram: no ambiente, na variante e na plataforma ao mesmo tempo.
- O lugar onde elas se encontram precisa existir no arquivo, isto é, ter uma plataforma escrita. Se não existir nenhum, o Runner recusa o arquivo e diz qual variável está sem lugar.
- Variável obrigatória e vazia gera um aviso, e a sessão roda mesmo assim. O aviso aparece só onde a variável vale: em **Nova sessão**, na **Visão geral** e para o Claude. A aba **Variáveis** também só lista a variável nos ambientes em que ela vale.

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

Em **Nova sessão**, a seção **Projetos ligados** mostra uma linha com a chave **Do seu código** para cada item de `requires`:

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

### “O projeto não informa uma versão do Node”

Adicione `"node": "22"` ao arquivo ou crie um `.nvmrc`.

### “O arquivo do projeto (.mobile-runner.json) é inválido”

A mensagem diz a linha, a propriedade e a correção. Casos comuns:

- propriedade que não existe neste guia;
- `${NOME}` diferente de `${PORT}` e `${HOST}`;
- `args` fora do `web`;
- plataforma em `environments` quando o arquivo tem `variants`;
- ambiente ou variante não declarados;
- nome reservado em `variables` (`MR_*`, `CI_*`, sistema);
- variável cujo escopo não encontra nenhuma plataforma escrita;
- `provides` sem `web` em nenhum ambiente.

### “Um script do arquivo do projeto (.mobile-runner.json) não existe no package.json desta versão do código”

A mensagem diz o nome. Confira o script ou a versão escolhida em **Branch ou tag**.

### “O arquivo do projeto (.mobile-runner.json) não configura esta plataforma”

A combinação de ambiente, variante e plataforma não está escrita. Escolha outra ou escreva-a.

### Mensagens de erro do arquivo, com a correção

O editor mostra a linha, o caminho da propriedade e o que fazer. Exemplos reais:

| O que você escreveu | O que o editor diz | Correção |
| --- | --- | --- |
| `"porta": 4200` dentro de `web` | `Linha 5, "environments.dsv.web.porta": a propriedade "porta" não existe aqui. Remova-a ou use uma destas: scripts, port, args.` | Troque `porta` por `port`. |
| Uma vírgula a mais ou uma aspa faltando | `Linha 1: o arquivo não é um JSON válido. Confira vírgulas, aspas e chaves perto desta linha.` | Confira a linha indicada e a anterior. |
| `args` dentro de `android` | `Linha 1, "environments.dsv.android.args": a propriedade "args" não existe aqui. Remova-a ou use uma destas: scripts, flavor.` | Mova o `args` para o `web` ou apague-o. |
| `"${FOO}"` dentro de `args` | `Linha 1, "environments.dsv.web.args[1]": ${FOO} não é uma variável conhecida. Em args só valem ${PORT} e ${HOST}.` | Use `${PORT}` ou `${HOST}`. |

### A sessão fica parada num passo de plataforma nativa

Algum script da plataforma é um servidor, como `start`. Mova-o para `web` e deixe só scripts que terminam.

### O app nativo abre sem as alterações mais recentes

Os scripts da plataforma não geram o build web ou não terminam com `cap copy` ou `cap sync`. Adicione os dois, nessa ordem.

### Faltou um passo que roda na instalação (`postinstall`)

A instalação padrão não roda os scripts de ciclo de vida. Coloque o comando como primeiro script da plataforma ou declare `install`.

### A porta fixa está ocupada

Use **Parar sessão** se a sessão for do Runner, ou **Encerrar processo** para outro programa. Para o Runner escolher a porta, use `${PORT}` em `args`.

### A linha do projeto ligado não aparece

O `name` de `requires` difere do `provides` do outro projeto, ou esse projeto não está cadastrado. Confira os dois arquivos e cadastre o projeto. Em app nativo, a seção só aparece com **Desenvolver**. Veja [Projetos ligados](projetos-ligados.md).

### Relacionados

- [Exemplos de projetos](exemplos-de-projetos.md): cinco arquivos completos e comentados.
- [Escolher ambiente](ambientes.md): os ambientes e as variáveis na aba **Variáveis**.
- [Projetos ligados](projetos-ligados.md): o `provides` e o `requires`.
- [Resolver problemas](problemas.md): as mensagens de erro do arquivo.
