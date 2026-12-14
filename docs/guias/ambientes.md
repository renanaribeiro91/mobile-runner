# Escolher ambiente

## Para que serve

**O que é:** a escolha do cenário em que o app roda (desenvolvimento, homologação, produção) e dos valores que ele recebe.

**Quando usar:** ao testar o mesmo código contra APIs diferentes, e ao preencher ou trocar os valores das variáveis.

Um ambiente diz o que roda em cada plataforma e quais variáveis o app recebe. Os ambientes vêm do `.mobile-runner.json` da versão escolhida, na ordem em que o arquivo os declara. Produção é um ambiente como qualquer outro.

Uma variável é um valor que o app recebe de fora, como o endereço da API. O mesmo nome pode ter um valor diferente em cada ambiente.

Exemplo com a Loja:

- Ela tem **Desenvolvimento** (`dsv`), **Homologação** (`hml`) e **Produção** (`prd`).
- A API de cada um é diferente, então `API_URL` e `AUTH_CLIENT_ID` têm um valor por ambiente.
- Você testa uma correção em `dsv` e confere em `hml` com o mesmo código, sem editar arquivo entre uma execução e outra.

Um exemplo de como o `.mobile-runner.json` descreve esses ambientes, e quais variáveis valem em cada um:

```json
{
  "schemaVersion": 3,
  "node": "22",
  "environments": {
    "dsv": { "name": "Desenvolvimento", "web": { "scripts": ["config:dsv", "start"] } },
    "hml": { "name": "Homologação", "web": { "scripts": ["config:hml", "start"] } },
    "prd": { "name": "Produção", "web": { "scripts": ["config:prd", "start"] } }
  },
  "variables": [
    { "name": "API_URL" },
    { "name": "AUTH_CLIENT_ID" },
    { "name": "SENTRY_DSN", "environments": ["prd"], "optional": true }
  ]
}
```

Aqui `API_URL` e `AUTH_CLIENT_ID` valem nos três ambientes. `SENTRY_DSN` vale só em `prd` e é opcional: vazia, não gera aviso.

## Antes de começar

- Cadastre o projeto ([Cadastrar projeto](cadastrar-projeto.md)).
- O que rodar fica no arquivo do projeto, que é versionado ([Configurar o projeto](arquivo-do-projeto.md)). Os valores das variáveis ficam guardados no Runner, nunca no arquivo.

## Passos

### Ver e editar os ambientes

1. Abra **Projetos**, clique no projeto e vá para **Configuração**. Resultado esperado: o editor mostra o `.mobile-runner.json` da **Versão** escolhida. Os ambientes estão em `environments`.
2. Edite o texto e clique em **Salvar no projeto**. **Desfazer alterações** volta ao texto salvo. Resultado esperado: aparece **Salvo em .mobile-runner.json da branch** com o nome da branch e o lembrete de fazer o commit quando quiser. Se um script do arquivo não existir no `package.json`, a mensagem lista os nomes. Erro de sintaxe mostra a linha e a coluna, e valor recusado mostra o campo e o que corrigir. Nos dois casos nada é salvo e o texto continua como você digitou.
3. Se a branch não tiver o arquivo, o editor mostra um **Modelo para começar**, montado com o que o Runner encontrou no projeto. Revise e clique em **Criar configuração**. Resultado esperado: o arquivo é gravado na pasta do projeto.
4. Se a **Versão** escolhida não for a branch em que a pasta está, o editor abre só para leitura e diz como editar. Resultado esperado: nenhum botão de salvar aparece.

### Preencher as variáveis de cada ambiente

1. Abra a aba **Variáveis** e escolha o **Ambiente**. Resultado esperado: aparecem só as variáveis que o arquivo declara para aquele ambiente, cada uma como **Preenchida**, **Vazia** ou **Vazia, opcional**. Sem variáveis declaradas, a aba explica como declarar uma.
2. Digite o valor e clique em **Salvar**. Resultado esperado: o estado muda para **Preenchida**. O botão do olho mostra o valor salvo e o esconde no clique seguinte.
3. Para não digitar tudo, clique em **Importar .env** e escolha o arquivo. Resultado esperado: as variáveis do ambiente que estão no arquivo passam a **Preenchida**, substituindo o valor anterior, e a tela lista os nomes importados. Se o arquivo tiver variáveis que o projeto não declara, a tela mostra os nomes e avisa que elas não chegam ao projeto. Declare-as em `variables` na aba **Configuração** ou tire-as do arquivo.
4. Para repassar os valores a um colega, clique em **Exportar .env**. O botão só liga quando há ao menos um valor preenchido. Resultado esperado: o Runner grava um arquivo `.env` com os valores daquele ambiente, só das variáveis que a versão escolhida declara, e o mostra na pasta. Variáveis cujo valor não cabe num `.env` ficam de fora, e a tela as lista. Quem recebe usa **Importar .env** no mesmo ambiente.

O arquivo exportado tem os valores em texto. Envie por um canal seguro.

Um `.env` exportado do ambiente `hml` tem este formato, uma variável por linha:

```
API_URL=https://api-hml.exemplo.com.br
AUTH_CLIENT_ID=loja-web-hml
```

### Rodar no ambiente escolhido

1. Em **Nova sessão**, escolha o **Projeto**, o **Ambiente** e, em **Plataforma**, onde rodar. Resultado esperado: os ambientes aparecem na ordem do arquivo. O campo **Ambiente** só aparece quando o projeto tem mais de um. Uma plataforma que o ambiente não configura fica desabilitada.
2. Clique em **Iniciar sessão**. Resultado esperado: o Runner verifica a seleção e, se puder rodar, abre **Sessões**.

### Como o valor chega ao app

O Runner entrega cada variável declarada aos scripts que ele roda como variável de ambiente, do mesmo jeito que um pipeline de CI entrega os segredos. O valor não é gravado em nenhum arquivo do projeto, e o código não é alterado.

Quem usa o valor é o script do projeto:

- Script Node: lê `process.env.NOME`.
- Script de shell: lê `$NOME`.
- O código que roda no navegador ou no aparelho não enxerga variáveis de ambiente. Antes do build, um script do projeto precisa gravar o valor num arquivo que o app lê, por exemplo trocando `${NOME}` num template de configuração.

Para saber o que declarar, procure no projeto os nomes que os scripts leem do ambiente: `process.env.NOME`, `$NOME`, `${NOME}` num template ou as linhas do `.env.example`. Ao gerar o **Modelo para começar**, o Runner já sugere os nomes do `.env.example`.

### Regras das variáveis

- O valor salvo na aba **Variáveis** é o que o projeto recebe. O `.env` da pasta do projeto não é lido.
- A sessão recebe só as variáveis que o arquivo declara em `variables`. Uma variável com `environments` existe só nos ambientes listados.
- Variável obrigatória sem valor gera um aviso, e a sessão roda mesmo assim. Variável opcional vazia não gera aviso.
- As ferramentas do Claude ([Usar com o Claude](claude.md)) não leem nem gravam os valores.

### Exemplo real

Projeto `loja-web`, para testar uma correção em `hml` com a API de homologação:

- Em **Projetos**, abra `loja-web`, vá para **Variáveis** e escolha o **Ambiente** `hml`. Resultado esperado: aparecem as variáveis declaradas para ele, como `API_URL` e `AUTH_CLIENT_ID`.
- Digite os valores de homologação e clique em **Salvar**. Resultado esperado: os dois estados mudam para **Preenchida**.
- Em **Nova sessão**, escolha o mesmo **Ambiente**, `hml`, e inicie. Resultado esperado: a sessão recebe os valores de homologação, sem nenhuma alteração no arquivo do projeto.

## Se der errado

### A verificação pede uma variável

Clique em **Informar valor** na linha da verificação, ou preencha o valor na aba **Variáveis**, no mesmo ambiente da sessão. Depois clique em **Iniciar sessão** de novo.

### “Este ambiente não é compatível com o projeto”

O ambiente escolhido não existe na versão selecionada. Escolha um que exista, ou confira em **Configuração** se a branch o declara.

### “Este projeto não declara variáveis. Para o projeto receber uma, declare o nome em variables, na aba Configuração.”

A aba **Variáveis** só lista nomes declarados no arquivo. Em **Configuração**, adicione a variável em `variables`, por exemplo `{ "name": "API_URL" }`, e salve.

### A tela diz que o arquivo importado tem variáveis que o projeto não declara

O Runner mostra os nomes e avisa que eles não chegam ao projeto. Declare-os em `variables` ou tire-os do arquivo `.env`.

### O valor salvo não chega ao app

O app no navegador ou no aparelho não lê variáveis de ambiente. Um script do projeto precisa gravar o valor num arquivo antes do build ([Como o valor chega ao app](#como-o-valor-chega-ao-app)). Confira também se o **Ambiente** da sessão é o mesmo em que você preencheu o valor.

### A aba diz que o arquivo é inválido

Corrija o texto no editor e salve. A mensagem diz a linha e o que ajustar.
