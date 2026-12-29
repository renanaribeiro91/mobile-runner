# Projetos ligados

## Para que serve

**O que é:** a ligação entre dois projetos cadastrados, em que um app usa o código de outro rodando na sua pasta.

**Quando usar:** quando você altera um microfrontend ou uma API e quer ver o efeito no app que a consome, sem publicar nada.

Um app pode rodar o código de outro projeto, na sua pasta, no lugar do endereço de sempre. Serve para uma tela de microfrontend, uma API local ou qualquer servidor HTTP que o app consome. O Runner liga os dois, inicia o que estiver parado e entrega o endereço ao app numa variável.

### Palavras deste guia

| Palavra | O que significa |
| --- | --- |
| **Microfrontend** | Uma parte de uma tela web que é desenvolvida e publicada separada do app principal. |
| **Host** | O app principal, que carrega as partes dos outros. |
| **Remote** | O projeto que oferece a parte (o microfrontend) ao host. |
| **Module Federation** | A técnica do webpack que deixa o host carregar o código do remote enquanto roda. |
| **API** | Um servidor que responde a chamadas HTTP do app. |
| **`localhost`** | O próprio computador. `http://localhost:4201` é um servidor rodando nele, na porta 4201. |
| **Porta** | O número que separa os servidores de um mesmo computador. |

### Como a ligação funciona

Os dois arquivos `.mobile-runner.json` usam o mesmo texto em `name`. Quem oferece escreve `provides`; quem usa escreve `requires`.

Projeto que oferece:

```json
"provides": { "name": "remote:carrinho", "path": "/remoteEntry.js", "label": "Carrinho" }
```

Projeto que usa:

```json
"requires": [{ "name": "remote:carrinho", "variable": "MFE_CARRINHO_URL" }]
```

O remote sobe antes do host: o Runner espera o remote ficar pronto e só então inicia o host, com a variável já preenchida. Em **Sessões**, a linha do remote mostra o andamento, como **iniciando…**, depois **pronto em** e o tempo, ou **reaproveitado** quando ele já estava rodando.

O Runner faz quatro coisas:

1. Lê os `requires` do app que você vai rodar.
2. Procura entre os projetos cadastrados quem oferece o mesmo `name`.
3. Mostra uma linha em **Projetos ligados** para cada item, com um seletor **Seu código** ou **Endereço publicado**. Com **Seu código**, em **Desenvolver** o projeto ligado roda da pasta dele, como ela está agora; em **Testar uma branch**, aparece o campo para escolher a branch ou tag dele.
4. Com a linha em **Seu código**, entrega `http://localhost:<porta><path>` na variável do app.

Regras:

- O `name` precisa ser idêntico nos dois arquivos, com maiúsculas e minúsculas. O formato é livre: `remote:carrinho`, `api:pagamentos`.
- O nome do repositório não importa.
- Quem usa escolhe a variável, e o código dele é quem a lê.
- `label` é o nome mostrado na tela. Sem ele, aparece o nome do projeto.
- Sem o Runner vale o mesmo: defina a variável à mão e rode o app.

### Exemplo A: microfrontend com Module Federation

No arquivo do remote:

```json
"provides": { "name": "remote:carrinho", "path": "/remoteEntry.js", "label": "Carrinho" }
```

No arquivo do host:

```json
"requires": [{ "name": "remote:carrinho", "variable": "MFE_CARRINHO_URL" }]
```

No `webpack.config.js` do host, a variável vira o endereço do remote:

```js
const carrinho = process.env.MFE_CARRINHO_URL || 'https://app.exemplo.com.br/carrinho/remoteEntry.js';
```

### Exemplo B: API local

No arquivo da API:

```json
"provides": { "name": "api:pagamentos", "path": "/", "label": "Pagamentos" }
```

No arquivo do app:

```json
"requires": [{ "name": "api:pagamentos", "variable": "API_URL" }]
```

No script que gera o ambiente do app:

```js
const apiUrl = process.env.API_URL || 'https://api.exemplo.com.br';
```

### Exemplo com os dois arquivos

`mfe-carrinho` oferece e `loja-host` usa. O `name` é igual nos dois:

```json
{
  "schemaVersion": 3,
  "environments": { "dsv": { "name": "Desenvolvimento", "web": { "scripts": ["start"], "port": 4201 } } },
  "provides": { "name": "remote:carrinho", "path": "/remoteEntry.js", "label": "Carrinho" }
}
```

```json
{
  "schemaVersion": 3,
  "environments": { "dsv": { "name": "Desenvolvimento", "web": { "scripts": ["start"], "port": 4200 } } },
  "requires": [{ "name": "remote:carrinho", "variable": "MFE_CARRINHO_URL" }]
}
```

Com **Seu código** escolhido, o `loja-host` recebe `MFE_CARRINHO_URL=http://localhost:4201/remoteEntry.js`.

### Exemplo completo

O host e o remote com `provides` e `requires`, passo a passo, estão no caso 5 de [Exemplos de projetos](exemplos-de-projetos.md).

## Antes de começar

- Cadastre os dois projetos ([Cadastrar projeto](cadastrar-projeto.md)).
- Escreva `provides` no projeto que oferece. Ele precisa de um ambiente com `web`, e de um só.
- Na pasta, o Runner leva cada alteração salva para o projeto ligado, mas quem recompila é o script da `web` dele. Use um script que recompila ao salvar, como `ng serve`, e não um build único servido como arquivos estáticos.
- Escreva `requires` no projeto que usa, e leia a variável no código dele.
- Para app nativo, escolha **Desenvolver** ou **Testar uma branch**, com as mesmas regras do navegador. O Runner abre uma ponte até o projeto ligado e entrega o endereço que o aparelho enxerga. O app precisa do Runner aberto.

## Passos

1. Em **Nova sessão**, escolha o projeto que usa. Resultado esperado: a seção **Projetos ligados** mostra uma linha para cada item, com um seletor: com **Seu código**, o Runner roda o projeto a partir do seu código junto com o app; com **Endereço publicado**, o app usa o endereço que já tem.
2. Ligue a chave dos itens que você quer rodar do seu código. Resultado esperado: ao lado do nome aparece **em execução**, quando o projeto já roda nessa versão, ou **inicia com a sessão**. Quando ele roda, a linha mostra **Rodando:** com a versão, a porta e desde quando, e **Vai usar a que já está rodando**. Em **Desenvolver**, a linha mostra a branch em que a pasta do projeto está, como `develop · local`: para rodar outra, troque a branch na pasta. Em **Testar uma branch**, a linha tem o campo da versão, que aceita a pasta ou uma branch, como `feat/X`. Quando mais de um projeto oferece o mesmo item, uma lista **de** seguida do nome do projeto deixa escolher qual.
3. Clique em **Iniciar sessão**. Resultado esperado: o Runner reaproveita o projeto em execução, ou o inicia e espera ele responder, e só então sobe o app. A sessão do app mostra a etapa **Projetos ligados**.
4. Na sessão do app, confira a linha **Ligado a** com o nome do projeto. Resultado esperado: clicar no nome abre a sessão do projeto, que mostra **Usado por** com o nome do app.
5. Na sessão do app, a lista **Projetos ligados** tem uma linha por projeto (o título traz o resumo, como **2 de 3 no seu código**; com mais de três projetos a lista rola). Em cada linha, o nome abre a sessão do projeto e o seletor mostra o que o app usa de fato; escolha **Seu código** ou **Endereço publicado** e confirme com **Trocar**. O estado fica na própria linha: **Reiniciando o servidor do app…** durante a troca e **Parado por você** quando a pessoa parou o projeto sabendo; só o código que falhou ao subir ganha aviso. Resultado esperado: o servidor só deste app reinicia na mesma sessão (cerca de 1 min, mesmo id, mesmos logs, mesma cópia do código e dependências reaproveitadas); no celular o app não é reinstalado, só reabre. Com **Endereço publicado**, a variável daquela ligação deixa de ser entregue e o app usa o padrão do próprio código. A sessão do projeto ligado continua rodando; pare-a se não for mais usar.
6. Clique em **Parar** na sessão do app. Resultado esperado: a confirmação oferece **Parar também** com o nome do projeto, só se este app o iniciou e nenhum outro o usa.
7. Clique em **Parar** na sessão do projeto ligado, usado por um app. Resultado esperado: a confirmação é **Parar <projeto>?**, diz que os apps seguem rodando com o endereço publicado e lista cada app que o usa com **Parar também** desmarcado (a lista rola a partir de 4 itens). O botão acompanha a escolha (**Parar <projeto>** ou **Parar N sessões**) e há **Cancelar**. Os apps que ficam mostram, ao lado do seletor do projeto ligado, **Parado por você · usando o endereço publicado**, até a pessoa voltar para o seu código. Ao parar o app, a mesma confirmação lista os projetos ligados: o que só ele usa vem marcado; o que outro app também usa vem desmarcado, com **Também usado por <app>**, e marcá-lo põe esse outro app no endereço publicado. Se o projeto parou sem essa confirmação (agente, outra janela, queda) ou falhou ao subir, o app mostra um aviso com o motivo real e **Voltar para o seu código** (e **Ver o erro** quando falhou).

### O que acontece em cada situação

| Situação | O que acontece |
| --- | --- |
| Chave desligada | Nenhuma variável é entregue; o app usa o endereço dele. |
| Projeto em execução na versão escolhida | A linha mostra a versão, a porta e desde quando ele roda, e diz **Vai usar a que já está rodando**. |
| Projeto em execução em outra versão | A linha diz **Rodando em outra versão**, mostra a que roda e diz que ela continua rodando. Outra sessão dele inicia ao lado, na versão escolhida. Se o projeto fixa a porta e outra versão a usa, o plano diz quem a ocupa e oferece **Parar a outra e usar esta**; depois de parar, o plano confere de novo, e o início não falha no meio. |
| Chave desligada, com o projeto rodando | A linha diz **Continua rodando**, com a versão, a porta e desde quando, e que isso não afeta o app, que usa o endereço dele. **Parar** é opcional; o Runner nunca para sozinho. |
| Projeto rodando sem nenhum app usando | Em **Sessões** aparece **Sem app usando**, com **Parar**. |
| Projeto parado, chave ligada | A linha mostra **inicia com a sessão**. O Runner o inicia como sessão própria, com a pasta do projeto, e espera responder. |
| Dois apps pedem o mesmo projeto na mesma versão ao mesmo tempo | Um único início; os dois usam a mesma sessão. |
| O projeto não sobe | O app não sobe. A mensagem diz qual projeto falhou e por quê. |
| O projeto para com o app rodando | A sessão do app avisa que o projeto parou e que o app ficou sem ele, com os botões **Iniciar de novo** e **Usar o endereço publicado**. |
| Trocar uma ligação para **Endereço publicado** e voltar | Só o servidor do app reinicia, na mesma sessão e na mesma porta. O projeto ligado não é iniciado nem parado; ao voltar para **Seu código**, ele é reaproveitado ou iniciado como hoje. Pedir o estado em que a ligação já está não faz nada. |
| Trocar com o projeto parado | Para **Endereço publicado**, nada além do reinício do app. Para **Seu código**, o projeto inicia; se não subir, o app segue como estava e a mensagem diz o motivo. |
| Duas trocas ao mesmo tempo no mesmo app | Um reinício só; a segunda espera a primeira. Outro destino pedido durante a troca é recusado (`LINK_SWITCH_BUSY`). |
| O servidor não volta ao trocar | A sessão falha com `LINK_SWITCH_FAILED` e a causa no log; nada fica preso. |
| App nativo no celular | A ponte daquela ligação no aparelho fecha com **Endereço publicado** e abre de novo com **Seu código**; o app não é compilado nem instalado de novo. |
| Um projeto usado por dois apps | Quem passou ao endereço publicado deixa de contar como usuário dele (**Usado por** e **Parar também** olham só quem ainda usa). |
| Parar o app | A confirmação oferece **Parar também** só para o que ele iniciou e que ninguém mais usa. Os outros aparecem com **continua: usado por** e o nome do app. |
| Parar o projeto ligado | A confirmação diz quais apps ficam sem ele. |
| Dois projetos oferecem o mesmo `name` | Nada vem ligado; a linha traz uma lista com os projetos para você escolher. |
| Um projeto oferece um `name` que nenhum app pede | Não aparece em lugar nenhum. |
| O projeto ligado também tem `requires` | Ele sobe com o padrão dele, sem as próprias ligações. |

## Se der errado

### A linha do projeto não aparece

O app pede um `name` que nenhum projeto cadastrado oferece. A seção só mostra itens que alguém oferece, e some se nenhum for. Cadastre o projeto que oferece e confira se o `name` é idêntico nos dois arquivos.

### A linha aparece, mas o app ignora o projeto

O código do app não lê a variável. Leia a variável de `requires` no código, como nos exemplos.

### Escolher a versão de cada projeto

Com a chave ligada, a linha mostra o campo da versão do projeto:

- Clique nele para escolher **Na pasta** (a branch em que o projeto está agora, com as alterações que ainda não foram salvas) ou uma branch ou tag.
- O Runner lê o arquivo `.mobile-runner.json` do projeto nessa versão, e uma versão sem `provides` compatível não serve.
- A escolha fica lembrada para esse app.
- Na CLI, use `--link carrinho@develop` para uma branch e `--link carrinho` para a pasta.
- No MCP, use `linkTo: [{ project: "carrinho", ref: "develop" }]`.

### O plano diz que o projeto usa a porta fixa e ela está em uso por outra versão

O arquivo do projeto fixa a porta, então só uma versão dele roda por vez. Use **Parar a outra e usar esta** no plano para encerrar a sessão da outra versão. O plano verifica de novo em seguida.

### O app mostra avisos sobre versões de bibliotecas compartilhadas

Esses avisos aparecem nos logs do app. O Runner não compara versões de bibliotecas; quem as resolve é o app.

### “Não foi possível iniciar o outro projeto que este app usa. A causa está no log da sessão dele.”

Abra a sessão do projeto ligado em **Sessões** e leia o log: ele diz o motivo.

### “O outro projeto escolhido tem mais de um ambiente Web, ou nenhum. Deixe só um no arquivo dele para o Runner saber qual iniciar.”

No `.mobile-runner.json` do projeto que oferece, deixe um único ambiente com `web`.

### “Dois projetos ligados atendem o mesmo item de requires do app. Deixe só um para cada.”

Escolha um dos projetos na lista **de** da linha.

### “Outro app ainda usa o projeto que você pediu para parar junto. Ele continua em execução.”

É o comportamento esperado: o projeto só para quando nenhum app o usa.

### A sessão do projeto ligado falha por porta ocupada

O projeto usa porta fixa e outro programa a ocupa. Encerre o programa que usa a porta, ou use `${PORT}` em `args`.

### O plano diz que o projeto tem mais de um ambiente Web, ou nenhum

O Runner só inicia sozinho um projeto com um único ambiente `web`. Deixe um ambiente com `web` no arquivo do projeto.

### Instalar o app não liga outros projetos

"Instalar o app não liga outros projetos: o app instalado usa o endereço publicado." O app instalado funciona sozinho e não passa pelo Runner. Para ligar outro projeto, escolha **Testar uma branch** ou **Desenvolver**.

### Relacionados

- [Exemplos de projetos](exemplos-de-projetos.md): o caso 5, os dois projetos completos.
- [Configurar o projeto](arquivo-do-projeto.md): o `provides` e o `requires` campo a campo.
- [Acompanhar o aparelho ao vivo](../acompanhar/ver-aparelho-no-runner.md): a linha do projeto ligado em **Sessões**.
