# Exemplos de projetos

## Para que serve

**O que é:** cinco projetos fictícios, do mais simples ao mais completo, com o `.mobile-runner.json` inteiro para copiar.

**Quando usar:** ao configurar um app pela primeira vez, ou para ver como se escreve um caso parecido com o seu.

### Qual caso é o meu?

| Meu app | Caso |
| --- | --- |
| Angular, só no navegador | [Caso 1](#caso-1-angular-no-navegador) |
| Ionic, no navegador e no celular | [Caso 2](#caso-2-ionic-no-navegador-e-no-celular) |
| Tem desenvolvimento, homologação e produção, cada um com a sua API | [Caso 3](#caso-3-varios-ambientes-com-variaveis) |
| O mesmo código gera dois apps, um por marca | [Caso 4](#caso-4-duas-marcas-no-mesmo-codigo) |
| Carrega telas de outro projeto (microfrontend) | [Caso 5](#caso-5-microfrontend-com-dois-projetos) |

Seu app pode juntar casos: um Ionic com vários ambientes usa o arquivo do caso 2 com as variáveis do caso 3.

## Antes de começar

- O projeto cadastrado ([Cadastrar projeto](cadastrar-projeto.md)).
- O `package.json` aberto. No arquivo do Runner você escreve **nomes de scripts** que já existem ali, nunca comandos.

## Passos

1. Copie o arquivo do caso mais parecido com o seu. Resultado esperado: você tem um ponto de partida que o Runner aceita.
2. Troque os nomes dos scripts pelos do seu `package.json` e a versão do Node pela do seu projeto. Resultado esperado: todo nome em `scripts` existe no `package.json`.
3. Em **Projetos**, abra o projeto, vá para **Configuração**, cole e clique em **Salvar no projeto** (ou **Criar configuração**, se ele ainda não tem o arquivo). Resultado esperado: o Runner aceita, ou mostra a linha a corrigir.
4. Em **Nova sessão**, escolha o projeto e o que cada caso indica. Resultado esperado: o app abre, e **Sessões** mostra cada etapa.

O que cada campo aceita, com todos os limites, está em [Configurar o projeto](arquivo-do-projeto.md).

### Caso 1: Angular no navegador

**O projeto:** `loja-web`, um site em Angular. No dia a dia, quem desenvolve roda `npm run start`.

O `package.json` dele tem:

```
"start": "ng serve"
```

O `.mobile-runner.json`:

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

| Linha | O que faz |
| --- | --- |
| `schemaVersion` | Versão do formato. É sempre `3`. |
| `node` | O Node que o projeto usa. O Runner baixa essa versão só para ele, sem mexer na sua. |
| `dsv` | O apelido do ambiente. Você escolhe. |
| `name` | O nome que aparece na tela. |
| `web` | O que rodar no navegador. |
| `scripts` | Os scripts, em ordem. No navegador, o último é o servidor. |
| `port` | A porta do servidor. Sem ela, vale a do `angular.json`. |

**Na tela:** projeto `loja-web`, plataforma **Navegador**, **Desenvolver**. Com um ambiente só, não há o que escolher.

**O que acontece:** o Runner copia o código, instala as dependências, roda `start` e abre `http://localhost:4200`. Ao salvar um arquivo, a página recarrega.

### Caso 2: Ionic no navegador e no celular

**O projeto:** `loja-app`, um app Ionic com Capacitor, com a pasta `android` e a pasta `ios`.

O `package.json` dele tem:

```
"start": "ng serve",
"build": "ng build",
"copiar:android": "cap copy android",
"copiar:ios": "cap copy ios"
```

O `.mobile-runner.json`:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": {
      "name": "Desenvolvimento",
      "web": { "scripts": ["start"], "port": 4200 },
      "android": { "scripts": ["build", "copiar:android"] },
      "ios": { "scripts": ["build", "copiar:ios"] }
    }
  }
}
```

| Linha | O que faz |
| --- | --- |
| `web` | O servidor. No celular ele também é usado, para as mudanças chegarem ao salvar. |
| `android` | Gera o app web e o copia para a pasta `android`. |
| `ios` | O mesmo, para a pasta `ios`. |

Compilar, ligar o aparelho, instalar e abrir é com o Runner. Não coloque `cap run`, `cap open` nem Gradle nos scripts, e deixe o servidor só em `web`: no celular, todo script precisa terminar.

**Na tela:** projeto `loja-app`, plataforma **Android** e o aparelho. Pode ser um celular conectado ou um emulador, que o Runner liga.
<!--mac-->

No Mac, escolha **iPhone** para um iPhone ou um simulador. O caminho é o mesmo, com o Xcode no lugar do Gradle.
<!--/mac-->

**O que acontece:** o Runner roda `build` e `copiar:android`, compila, instala e abre o app no aparelho. A tela do aparelho aparece em **Sessões**.

### Caso 3: vários ambientes, com variáveis

**O projeto:** `loja-web` cresceu. Agora tem três ambientes, cada um com a sua API, e a homologação e a produção usam uma chave de mapa.

O endereço da API não fica no código. Um script do projeto lê as variáveis e escreve o `environment.ts` antes de o app subir:

```js
import { writeFileSync } from 'node:fs';

const { API_URL = '', MAPS_KEY = '' } = process.env;
writeFileSync('src/environments/environment.ts',
  `export const environment = ${JSON.stringify({ apiUrl: API_URL, mapsKey: MAPS_KEY }, null, 2)};\n`);
```

O `package.json` dele tem:

```
"env:gerar": "node scripts/gerar-environment.mjs",
"start": "ng serve"
```

O `.mobile-runner.json`:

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
    { "name": "MAPS_KEY", "environments": ["hml", "prd"], "optional": true }
  ]
}
```

| Linha | O que faz |
| --- | --- |
| `scripts` | Primeiro gera o arquivo, depois sobe o servidor. |
| `variables` | Só os **nomes**. O arquivo vai para o Git, então nenhum valor entra aqui. |
| `API_URL` | Vale nos três ambientes, com um valor em cada. |
| `MAPS_KEY` | Vale só em homologação e produção. |
| `optional` | O app funciona sem ela. |

**Na tela:** no projeto, aba **Variáveis**, preencha os valores de cada ambiente. Em **Nova sessão**, escolha o **Ambiente**.

**O que acontece:** o Runner entrega os valores daquele ambiente ao script, que gera o `environment.ts` na cópia de trabalho. A sua pasta não muda.

### Caso 4: duas marcas no mesmo código

**O projeto:** `loja-app` agora gera dois apps, Loja e Loja Empresas. Cada marca tem os seus scripts e, no Android, o seu flavor (a versão do app definida no Gradle).

O `package.json` dele tem:

```
"start:loja": "ng serve --configuration loja",
"start:empresas": "ng serve --configuration empresas",
"build:loja": "ng build --configuration loja",
"build:empresas": "ng build --configuration empresas",
"copiar:android": "cap copy android"
```

O `.mobile-runner.json`:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": { "name": "Desenvolvimento" }
  },
  "variants": {
    "loja": {
      "name": "Loja",
      "environments": {
        "dsv": {
          "web": { "scripts": ["start:loja"], "port": 4200 },
          "android": { "scripts": ["build:loja", "copiar:android"], "flavor": "loja" }
        }
      }
    },
    "empresas": {
      "name": "Loja Empresas",
      "environments": {
        "dsv": {
          "web": { "scripts": ["start:empresas"], "port": 4201 },
          "android": { "scripts": ["build:empresas", "copiar:android"], "flavor": "empresas" }
        }
      }
    }
  }
}
```

| Linha | O que faz |
| --- | --- |
| `environments` | Com marcas, guarda só o nome de cada ambiente. |
| `variants` | Uma entrada por marca. |
| `variants.loja.environments.dsv` | O que rodar para a Loja em Desenvolvimento. |
| `flavor` | Qual versão do app o Android compila. |
| `port` | Portas diferentes, para as duas marcas rodarem ao mesmo tempo. |

**Na tela:** depois do projeto, escolha a marca em **Variante**.

**O que acontece:** o Runner roda só os scripts daquela marca. Uma combinação que não está no arquivo aparece desabilitada.

### Caso 5: microfrontend, com dois projetos

**Os projetos:** `loja-host` é o app principal e mostra a tela do carrinho, que vem de `mfe-carrinho`. Os dois estão cadastrados no Runner.

O arquivo de quem **oferece** a tela, `mfe-carrinho`:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": { "name": "Desenvolvimento", "web": { "scripts": ["start"], "port": 4201 } }
  },
  "provides": { "name": "remote:carrinho", "path": "/remoteEntry.js", "label": "Carrinho" }
}
```

O arquivo de quem **usa** a tela, `loja-host`:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": { "name": "Desenvolvimento", "web": { "scripts": ["start"], "port": 4200 } }
  },
  "requires": [{ "name": "remote:carrinho", "variable": "MFE_CARRINHO_URL" }]
}
```

| Linha | O que faz |
| --- | --- |
| `provides.name` e `requires.name` | O nome combinado. Precisa ser igual nos dois. |
| `path` | O arquivo que o carrinho entrega. |
| `label` | O nome que aparece na tela. |
| `variable` | A variável em que o `loja-host` recebe o endereço do carrinho. |

O código do `loja-host` precisa ler essa variável, com o endereço publicado como reserva. No `webpack.config.js`:

```js
remotes: {
  carrinho: `carrinho@${process.env.MFE_CARRINHO_URL || 'https://loja.exemplo.com.br/carrinho/remoteEntry.js'}`,
},
```

**Na tela:** projeto `loja-host`. Em **Projetos ligados**, na linha do carrinho, escolha **Seu código** para rodar o `mfe-carrinho` junto, ou **Endereço publicado** para usar o que já está no ar.

**O que acontece:** o Runner sobe o carrinho, espera ficar pronto e inicia o `loja-host` com o endereço `http://localhost:4201/remoteEntry.js`. O passo a passo está em [Projetos ligados](projetos-ligados.md).

## Se der errado

| O que acontece | Por quê | O que fazer |
| --- | --- | --- |
| O Runner diz que um script não existe | O nome em `scripts` não está no `package.json` dessa versão | Corrija o nome ou crie o script. |
| O app abre sem o endereço da API | O script que gera o arquivo não rodou antes, ou a variável está vazia | Coloque-o antes de `start` ou `build` e confira a aba **Variáveis**. |
| O app no celular abre uma versão antiga | Falta gerar ou copiar o app web | Em `android` e `ios`, use os dois scripts: gerar e depois copiar. |
| A sessão no celular não sai de uma etapa | Um dos scripts é um servidor e nunca termina | Deixe `start` só em `web`. |
| O projeto ligado não aparece | O `name` é diferente nos dois arquivos, ou o outro projeto não está cadastrado | Use o mesmo texto e cadastre o projeto. |

Para outros erros, veja [Resolver problemas](../problemas/problemas.md).
