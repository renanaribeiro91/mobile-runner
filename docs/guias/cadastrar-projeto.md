# Cadastrar projeto

## Para que serve

**O que é:** dizer ao Runner qual pasta Git do seu computador é um projeto.

**Quando usar:** uma vez por app, antes da primeira sessão, e de novo se você mover a pasta do projeto.

O cadastro só lê a pasta: procura o app, o gerenciador de dependências e as plataformas. Nenhum comando do projeto roda e nada na pasta é alterado.

Uma pasta com um único app é cadastrada direto. Num **monorepo**, que é um repositório com vários apps, o Runner encontra os apps e pergunta qual cadastrar. Cada app vira um projeto, e dois projetos podem rodar juntos ([Projetos ligados](projetos-ligados.md)).

### Palavras deste guia

| Palavra | O que significa |
| --- | --- |
| **Repositório Git** | Uma pasta com a subpasta oculta `.git`, onde o Git guarda o histórico do código. |
| **Clonar** | Baixar um repositório para o seu computador com `git clone`. |
| **Lockfile** | O arquivo que guarda a versão exata de cada dependência. Ele garante que todo mundo instale as mesmas versões. |
| **Gerenciador de pacotes** | O programa que baixa as dependências: npm, yarn ou pnpm. |
| **Workspace** | Uma pasta de monorepo que reúne vários pacotes com um lockfile só. |

## Antes de começar

- Tenha o repositório clonado no computador. O cadastro pede a pasta, não um endereço da internet, e ela precisa ser um repositório Git, com a pasta `.git`. Para clonar: `git clone URL_DO_REPOSITORIO loja-app`.
- O projeto deve ter um lockfile. Os nomes aceitos são `package-lock.json` (npm), `yarn.lock` (yarn) e `pnpm-lock.yaml` (pnpm). O Runner instala as dependências por ele, sem mudar as versões, inclusive em workspaces.
- O gerenciador vem do campo `packageManager` do `package.json` ou do único lockfile da pasta. Yarn e pnpm são baixados pelo Runner na versão do `packageManager` (sem o campo, yarn 1.22.22 e pnpm 10.34.9). Você não precisa instalá-los.
- O registro npm, que é o servidor de onde as dependências vêm, é o do `.npmrc` do projeto ou do seu `~/.npmrc`. O Runner aproveita do `.npmrc` do projeto só `legacy-peer-deps` e os servidores declarados por escopo. O token vem de **Ajustes** ou do seu `~/.npmrc`, e nenhum token do `.npmrc` do projeto é usado.
- bun não é aceito.
- Para instalar de outro jeito, declare `install` no arquivo do projeto, com o nome de um script do `package.json` ([Configurar o projeto](arquivo-do-projeto.md)).

Estrutura de uma pasta pronta para cadastrar:

```
loja-app/
  .git/
  angular.json
  package.json
  package-lock.json
  src/
```

## Passos

### Cadastrar

1. Abra **Projetos**. Se outro projeto estiver aberto, clique em **Todos os projetos**. Resultado esperado: sem projetos, a tela mostra **Nenhum projeto ainda**, com o texto "Escolha a pasta de um projeto Git deste computador." e o botão **Adicionar projeto**. Com projetos, a lista aparece abaixo do botão, e **Em execução** marca os que têm sessão rodando.
2. Clique em **Adicionar projeto** e escolha a pasta. Resultado esperado: o botão mostra **Analisando…** enquanto o Runner lê a pasta.
3. Se a pasta tiver mais de um app, escolha em **Qual app?** (cada opção diz em que plataformas o app roda, por exemplo "Roda em Navegador, Android") e clique em **Adicionar**. Resultado esperado: aparece **Projeto adicionado.** e a página do projeto abre.
4. Conheça a página do projeto. Resultado esperado: no topo ficam **Todos os projetos**, o nome, **Nova sessão** e o menu **Mais ações**. Abaixo ficam o campo **Versão**, que começa na branch em que a pasta está, e as abas **Visão geral**, **Configuração**, **Variáveis** e **Telas conhecidas**.
   - **Visão geral**: onde o app roda (**Roda em**), os **Ambientes**, a **Pasta** (**Mostrar na pasta**) e a verificação do projeto.
   - **Configuração**: o editor do `.mobile-runner.json` ([Configurar o projeto](arquivo-do-projeto.md)).
   - **Variáveis**: os valores de cada ambiente ([Escolher ambiente](ambientes.md)).
   - **Telas conhecidas**: os caminhos e avisos que o agente aprendeu deste app ([Telas conhecidas](telas-conhecidas.md)).

O campo **Versão** escolhe de qual branch ou tag **Visão geral**, **Configuração** e **Variáveis** leem; **Telas conhecidas** vale para todas. O que você editar só é salvo quando a **Versão** é a branch em que a pasta está.

### Escolher o código que vai rodar

Em **Nova sessão**, **O que você quer fazer** define de onde vem o código:

| Opção | O que roda | Quando usar |
| --- | --- | --- |
| **Desenvolver** | A sua pasta como está, e cada arquivo salvo chega ao app (Live Reload). Precisa do Runner aberto. | Você está programando e quer ver o resultado na hora. |
| **Testar uma branch** | O último commit da **Branch ou tag** escolhida, sem recarga. Precisa do Runner aberto e acompanha console, rede e tela. | Você quer testar uma versão pronta, sem as suas alterações locais. |
| **Instalar o app** | O app completo, no aparelho, sem sessão. Funciona sozinho, com o Runner fechado. | Você quer deixar o app com alguém, ou usá-lo sem o computador. |

A diferença completa está em [Live Reload](live-reload.md).

A lista de projetos atualiza sozinha ao adicionar ou remover um projeto, na tela, pelo Claude ou em outra janela do Runner.

### Remover

1. Abra o menu **Mais ações** do projeto e clique em **Remover projeto**. Na lista, o ícone de lixeira faz o mesmo. Resultado esperado: o aviso **Remover este projeto?** pede confirmação.
2. Confirme em **Remover projeto**. Resultado esperado: o projeto sai da lista e a tela mostra **Projeto removido.** A pasta e o código no seu computador não são apagados.

Se a pasta de um projeto cadastrado for movida ou apagada, a lista mostra o problema e o botão **Escolher a nova pasta**, que refaz o cadastro no novo lugar.

### Exemplo real

Você tem a pasta `~/Projetos/loja-web`, um único app, com `package-lock.json` na raiz:

1. Abra **Projetos**, clique em **Adicionar projeto** e escolha a pasta. Resultado esperado: aparece **Projeto adicionado.** e a página do projeto abre em **Visão geral**.
2. Se a pasta for um monorepo com `loja-web` e `loja-admin`, escolha `loja-web` em **Qual app?** e clique em **Adicionar**. Resultado esperado: só o app escolhido vira projeto.

## Se der errado

### “O projeto não informa uma versão do Node que o Runner reconheça. Informe a versão na propriedade node do arquivo do projeto (.mobile-runner.json) ou no .nvmrc do app.”

Declare a versão do Node de um destes jeitos:

- `"node": "22"` no `.mobile-runner.json` ([Configurar o projeto](arquivo-do-projeto.md));
- um `.nvmrc` na raiz, com uma linha como `22`;
- `.node-version`, `engines.node` ou `volta.node` no `package.json`, `.tool-versions` ou os arquivos de CI do projeto, como `.gitlab-ci.yml`, que o Runner também procura.

### “O Runner não encontrou como rodar este app na web. Confira se é o app certo e se ele tem os alvos serve e build.”

Confira se escolheu o app certo e se ele tem os alvos `serve` e `build` no `angular.json`. Um alvo é uma tarefa que o Angular sabe executar, como subir o servidor (`serve`) ou gerar o app (`build`).

### “O projeto usa um formato de dependências que o Runner ainda não aceita: bun, vários pacotes fora do padrão ou listas fixas em conflito.”

A mensagem lista três casos. Para lockfiles em conflito, como `package-lock.json` e `yarn.lock` ao mesmo tempo, deixe só o do gerenciador que o time usa.

### “O arquivo .yarnrc.yml do projeto não é válido.”

Corrija o arquivo no repositório do app.

### “Essa versão do código não existe. Escolha outra.” ou “Não foi possível atualizar as versões do projeto. Tente de novo ou escolha outra versão do código.”

Confira o nome da branch e se a VPN está ligada. Depois atualize as referências do projeto com `git fetch` na pasta.

### “Este projeto já está cadastrado com outra pasta. Remova o cadastro anterior antes de adicionar de novo.”

O mesmo repositório não pode ter dois cadastros. Remova o projeto antigo em **Remover projeto** e adicione de novo.

### “O repositório tem mais de um app, ou o app informado não existe. Informe o nome do app que quer cadastrar.”

Escolha o app em **Qual app?** e clique em **Adicionar**.

### O cadastro falhou

Leia a mensagem e a ação na tela e clique em **Escolher outra pasta** para tentar de novo.
