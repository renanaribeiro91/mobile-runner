# Exemplos de projetos

## Para que serve

**O que é:** modelos completos de `.mobile-runner.json` para copiar.

**Quando usar:** ao configurar um app pela primeira vez, ou quando quer ver como um caso parecido com o seu foi escrito.

Cinco casos reais de configuração, do mais simples ao mais completo. Cada um mostra o cenário, a estrutura de pastas, o `.mobile-runner.json` completo, os scripts do `package.json` que ele chama, o que escolher em **Nova sessão** e o que o Runner faz em cada fase. Use como modelo: copie o caso mais próximo do seu app e troque os nomes.

Os casos usam nomes genéricos: `loja-web`, `loja-app`, `loja-host` e `mfe-carrinho`. Os scripts (`start`, `build`, `env:gerar` e outros) são nomes que o próprio projeto define; o Runner só chama o que estiver no contrato.

Campo a campo, o formato está em [Configurar o projeto](arquivo-do-projeto.md). Ligação entre dois projetos está em [Projetos ligados](projetos-ligados.md).

### Qual caso é o meu?

| Meu app | Caso |
| --- | --- |
| Angular, só no navegador | [Caso 1](#caso-1-app-angular-no-navegador) |
| Ionic com Capacitor, no navegador e no Android | [Caso 2](#caso-2-app-ionic-angular-com-capacitor) |
| Um app que carrega telas de outro projeto | [Caso 3](#caso-3-micro-front-end-angular-com-host-e-remote) |
| Vários ambientes, com valores diferentes em cada um | [Caso 4](#caso-4-varios-ambientes-e-variaveis-do-cofre) |
| O app precisa de um arquivo de configuração gerado antes do build | [Caso 5](#caso-5-script-de-preparo-que-gera-o-environmentts) |

## Antes de começar

- Cada projeto cadastrado ([Cadastrar projeto](cadastrar-projeto.md)).
- Os scripts citados existem no `package.json` da versão que você vai rodar. Se faltar um, a verificação em **Nova sessão** lista o nome.
- As variáveis do ambiente preenchidas na aba **Variáveis** ([Escolher ambiente](ambientes.md)).

## Passos

Cada caso segue a mesma ordem. As fases são as de **Sessões**: **Copiar código**, **Dependências**, **Preparar** e **Iniciar**.

1. Escolha o caso mais parecido com o seu app. Resultado esperado: você tem a estrutura e o `.mobile-runner.json` de referência para copiar.
2. Troque os nomes, os scripts e as portas pelos do seu projeto, conferindo o `package.json` da versão que vai rodar. Resultado esperado: nenhum script do arquivo fica fora do `package.json`.
3. Confira cada campo com [Configurar o projeto](arquivo-do-projeto.md) e salve em **Configuração**. Resultado esperado: o arquivo é aceito e a aba **Visão geral** mostra o ambiente e a plataforma que você configurou.

### Caso 1: app Angular no navegador

- Cenário: um app Angular comum, rodando como página web no ambiente de desenvolvimento.
- Estrutura:

```
loja-web/
  angular.json
  package.json
  package-lock.json
  .mobile-runner.json
  src/
```

- `.mobile-runner.json`:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": {
      "name": "Desenvolvimento",
      "web": { "scripts": ["start"], "port": 4200 }
    }
  }
}
```

- Campos: `schemaVersion` é a versão do formato, sempre `3`. `node` é a versão do Node que o projeto pede; `"22"` vale para qualquer 22.x. `environments.dsv` é o ambiente, com o id livre. `name` é o nome que aparece para quem escolhe. `web.scripts` lista os scripts em ordem; como há um só, ele é o servidor. `port` é a porta fixa; sem ela, o Runner usa a porta que o `angular.json` declara.
- Scripts chamados: `"start": "ng serve"` no `package.json`:

```json
{
  "name": "loja-web",
  "scripts": {
    "start": "ng serve",
    "build": "ng build"
  }
}
```

- Em **Nova sessão**: **Projeto** `loja-web`; **Plataforma** **Navegador**; **Desenvolver** (ou **Testar uma branch**, com a **Branch ou tag** escolhida). O campo **Ambiente** não aparece, porque há um só.
- O que acontece em cada fase:
  - **Copiar código**: a cópia de trabalho recebe o último commit e, em Live Reload, as alterações da sua pasta.
  - **Dependências**: as dependências entram pelo lockfile, na versão do Node do campo `node`.
  - **Preparar**: não há passo antes do servidor, porque o último script é o servidor.
  - **Iniciar**: o `ng serve` sobe na porta 4200. Quando aparece **Pronto no navegador**, **Abrir** mostra o app.

### Caso 2: app Ionic Angular com Capacitor

- Cenário: um app Ionic com Angular e Capacitor. No navegador ele roda pelo servidor; no Android, o Runner compila o projeto nativo e instala o app.
<!--mac-->
No Mac, o mesmo projeto também roda no iPhone e no simulador, com o Xcode no lugar do Gradle.
<!--/mac-->
- Estrutura:

```
loja-app/
  angular.json
  capacitor.config.ts
  package.json
  package-lock.json
  .mobile-runner.json
  android/
  ios/
  src/
```

- `.mobile-runner.json`:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": {
      "name": "Desenvolvimento",
      "web": { "scripts": ["start"], "port": 4200 },
      "android": { "scripts": ["build", "cap:android"] },
      "ios": { "scripts": ["build", "cap:ios"] }
    }
  }
}
```

- Campos: cada plataforma tem a sua lista de `scripts`. Em `android` e `ios`, todos os scripts são passos que terminam, e depois deles o Runner compila o projeto nativo sozinho. `flavor` (Android) é opcional: sem ele, o Runner usa o flavor de mesmo nome do ambiente, se existir, ou o build de depuração padrão.
<!--mac-->
`scheme` (iPhone) também é opcional: sem ele, o Runner usa o scheme `App`, ou o único compartilhado.
<!--/mac-->
- Ponto importante: quando o ambiente declara scripts de preparo, eles substituem o padrão do Capacitor. Por isso `cap:android` precisa chamar `cap copy`. Atualize o `cap update` dentro dele, se o projeto usa.
- Scripts chamados:
  - `"start": "ng serve"`, o servidor do navegador, que também serve o Live Reload no aparelho;
  - `"build": "ng build"`, o build web;
  - `"cap:android": "npx cap copy android"`, e `"cap:ios": "npx cap copy ios"`. Use `copy`; o Runner não usa `cap sync`.
- Em **Nova sessão**, com **Desenvolver**:
  - **Navegador**: o servidor do `start` sobe, e **Abrir** mostra o app.
  - **Android**: o campo **Aparelho** aparece. O app instalado busca as telas no servidor do `start` do mesmo ambiente, então a mudança salva chega sem reinstalar.
<!--mac-->
- **iPhone**: o mesmo caminho do Android, com o aparelho do Mac; o app compila pelo Xcode.
<!--/mac-->
- Em **Nova sessão**, com **Instalar o app**, **De uma branch** e uma **Branch ou tag** (uma tag, por exemplo): o Runner compila o commit e instala o app no aparelho com **Instalar no aparelho**. Esse app funciona sem o Runner e não tem Live Reload.
- O que acontece em cada fase (Android, Live Reload):
  - **Copiar código**: a cópia recebe o commit da branch e as alterações da pasta.
  - **Dependências**: dependências pelo lockfile.
  - **Preparar**: roda `build`, depois `cap:android`, que copia o build web para `android/`.
  - **Iniciar**: o Runner compila com o Gradle (`assembleDebug`), liga o emulador ou usa o celular, instala e abre. O servidor do `start` continua no ar para o Live Reload.
<!--mac-->
No iPhone, a preparação é a mesma e o Runner roda o `xcodebuild` com o scheme no lugar do Gradle.
<!--/mac-->

### Caso 3: micro front-end Angular com host e remote

- Cenário: `loja-host` é o app principal e carrega a tela do carrinho do remote `mfe-carrinho` por Module Federation. Os dois são cadastrados, e o host liga o remote ao rodar.
- Estrutura, em duas pastas:

```
loja-host/
  angular.json
  webpack.config.js
  .mobile-runner.json
mfe-carrinho/
  angular.json
  webpack.config.js
  .mobile-runner.json
```

- `.mobile-runner.json` do remote (`mfe-carrinho`, quem oferece):

```json
{
  "schemaVersion": 3,
  "environments": {
    "dsv": {
      "name": "Desenvolvimento",
      "web": { "scripts": ["start"], "port": 4201 }
    }
  },
  "provides": { "name": "remote:carrinho", "path": "/remoteEntry.js", "label": "Carrinho" }
}
```

- `.mobile-runner.json` do host (`loja-host`, quem usa):

```json
{
  "schemaVersion": 3,
  "environments": {
    "dsv": {
      "name": "Desenvolvimento",
      "web": { "scripts": ["start"], "port": 4200 }
    }
  },
  "requires": [{ "name": "remote:carrinho", "variable": "MFE_CARRINHO_URL" }]
}
```

- Campos: `provides` declara o endereço que o remote oferece; `name` precisa ser igual ao `name` do `requires` do host, com as mesmas maiúsculas e minúsculas. `path` é o caminho a partir do endereço do servidor, e `label` é o nome mostrado na tela. `requires` lista o que o host usa; `variable` é a variável que recebe o endereço. O nome da variável é livre dentro das regras, e o código do host é quem a lê.
- Como o Runner entrega o endereço: com `start` no remote, o Runner sobe o remote na porta 4201 e o host recebe `http://localhost:4201/remoteEntry.js` em `MFE_CARRINHO_URL`. Sem `provides` do lado do remote, nada é entregue, e o host usa o endereço padrão dele.
- Quando o projeto usa Module Federation, o Runner gera esse contrato sozinho ao cadastrar, a partir do `webpack.config.js` com `ModuleFederationPlugin` ou `withModuleFederationPlugin`. Confira o gerado antes de usar.
- Scripts chamados: `"start"` em cada projeto, com o `webpack.config.js` do Angular que expõe (remote) ou consome (host) o remote. No host, o `webpack.config.js` lê a variável no build:

```js
remotes: {
  carrinho: `carrinho@${process.env.MFE_CARRINHO_URL || 'http://localhost:4201/remoteEntry.js'}`,
},
```

- Em **Nova sessão**, escolha `loja-host`, **Navegador** e **Ambiente** `dsv`. A seção **Projetos ligados** aparece com uma linha para `remote:carrinho`, que lista os projetos cadastrados que oferecem esse nome. Ligue a chave **Do seu código**: aparece o campo da branch ou tag do `mfe-carrinho`.
- O que acontece em cada fase:
  - **Copiar código**: cada projeto recebe a própria cópia de trabalho.
  - **Dependências**: as dependências de cada um, pelo lockfile.
  - **Preparar**: o host espera o remote ficar pronto. Em **Sessões**, a linha do remote aparece como `mfe-carrinho: iniciando…` e, depois, como `pronto em` um tempo, ou `reaproveitado` se o remote já estava rodando.
  - **Iniciar**: o host sobe na porta 4200 com a variável `MFE_CARRINHO_URL` já preenchida. Parar o host não para o remote se outro projeto ainda o usa.

### Caso 4: vários ambientes e variáveis do cofre

- Cenário: um app Angular web com três ambientes comuns, `dsv`, `hml` e `prd`. Cada um tem a própria API. A chave de API vale só em homologação e produção.
- Estrutura: a mesma do caso 1, mais um script que gera o arquivo de ambiente (caso 5 explica esse script em detalhe).
- `.mobile-runner.json`:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": { "name": "Desenvolvimento", "web": { "scripts": ["env:gerar", "start"], "port": 4200 } },
    "hml": { "name": "Homologação", "web": { "scripts": ["env:gerar", "start"], "port": 4200 } },
    "prd": { "name": "Produção", "web": { "scripts": ["env:gerar", "start"], "port": 4200 } }
  },
  "variables": [
    { "name": "API_URL" },
    { "name": "AUTH_CLIENT_ID" },
    { "name": "API_KEY", "environments": ["hml", "prd"] },
    { "name": "SENTRY_DSN", "environments": ["prd"], "optional": true }
  ]
}
```

- Campos: `variables` lista só os nomes. `environments` numa variável diz em quais ambientes ela vale; sem a lista, ela vale em todos. `optional: true` diz que o app funciona sem ela, então o Runner não avisa quando estiver vazia. Produção é um ambiente como os outros, sem confirmação extra.
- Segredos: o contrato não tem campo de segredo. Todo valor fica no cofre do Runner, guardado por projeto e ambiente (no macOS, no Keychain), e nunca no arquivo nem no log. Na aba **Variáveis**, o olho mostra o valor salvo; **Exportar .env** gera um arquivo com os valores só quando a pessoa pede.
- Scripts chamados: `"env:gerar": "node scripts/gerar-environment.mjs"`, e `"start": "ng serve"`.
- Em **Nova sessão**: **Ambiente** aparece com `dsv`, `hml` e `prd`. Em **Variáveis**, cada ambiente mostra só as variáveis que valem nele: `API_KEY` não aparece em `dsv`.
- O que acontece em cada fase:
  - **Copiar código**: o código sai do commit ou da pasta, como nos outros casos.
  - **Dependências**: dependências pelo lockfile.
  - **Preparar**: o Runner entrega as variáveis do ambiente como variáveis de ambiente do processo, e `env:gerar` lê `process.env`. Se `API_KEY` estiver vazia em `hml`, a sessão avisa, e roda mesmo assim.
  - **Iniciar**: o `ng serve` sobe com o arquivo gerado.

### Caso 5: script de preparo que gera o environment.ts

- Cenário: o app Angular precisa de `src/environments/environment.ts` com os valores do ambiente. O projeto tem um script que lê as variáveis e escreve o arquivo. Esse caso usa o app Ionic do caso 2 com o mesmo script antes do build nativo.
- Estrutura:

```
loja-app/
  package.json
  .mobile-runner.json
  scripts/
    gerar-environment.mjs
  src/
    environments/
      environment.ts
```

- Script do projeto, `scripts/gerar-environment.mjs`:

```js
import { writeFileSync } from 'node:fs';

const valor = nome => process.env[nome] ?? '';
writeFileSync('src/environments/environment.ts',
  `export const environment = {\n  apiUrl: '${valor('API_URL')}',\n  authClientId: '${valor('AUTH_CLIENT_ID')}',\n};\n`);
```

- `.mobile-runner.json`: o mesmo do caso 2, com `env:gerar` antes de cada passo:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": {
      "name": "Desenvolvimento",
      "web": { "scripts": ["env:gerar", "start"], "port": 4200 },
      "android": { "scripts": ["env:gerar", "build", "cap:android"] }
    }
  },
  "variables": [
    { "name": "API_URL" },
    { "name": "AUTH_CLIENT_ID" }
  ]
}
```

- Scripts chamados: `"env:gerar": "node scripts/gerar-environment.mjs"`, `"build": "ng build"`, `"cap:android": "npx cap copy android"`, e `"start": "ng serve"`.
- Em **Nova sessão**: o caminho é o do caso 2. O script roda antes do servidor e antes do build.
- Pontos que o Runner garante: o arquivo é gerado na cópia de trabalho da sessão, não na sua pasta. Os valores vêm da aba **Variáveis**, nunca do `.env` da pasta.
- O que acontece em cada fase:
  - **Copiar código**: a cópia recebe o commit ou a pasta.
  - **Dependências**: dependências pelo lockfile.
  - **Preparar**: `env:gerar` escreve o `environment.ts`; depois `build` e `cap:android` rodam em ordem. Se um script falhar, a etapa para no primeiro erro e os seguintes não rodam.
  - **Iniciar**: no navegador, o `start` sobe o servidor; no Android, o Runner compila com o Gradle e instala.

## Se der errado

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "Faltam variáveis do projeto. Informe os valores em Variáveis." | Uma variável obrigatória está vazia no ambiente escolhido. | Preencha o valor na aba **Variáveis**, no mesmo ambiente da sessão. |
| O script do contrato não aparece no `package.json` | O nome em `scripts` não existe na versão do código. | Crie o script ou corrija o nome no `.mobile-runner.json`. A verificação lista o nome. |
| O app abre sem o valor da API | O script de preparo não rodou, ou não lê `process.env`. | Confira a ordem em `scripts`: o script de preparo vem antes do servidor ou do build. |
| O remote não aparece em **Projetos ligados** | O `name` de `provides` e de `requires` não são iguais, ou o remote não está cadastrado. | Use o mesmo texto nos dois arquivos e cadastre o remote. |
| O Android não instala com `cap:android` | O script não tem `cap copy`, então o projeto nativo não recebeu o build web. | Inclua `npx cap copy android` no script do ambiente. |

Para outros erros, veja [Resolver problemas](problemas.md).
