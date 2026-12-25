# Mobile Runner

Aplicativo para rodar projetos Angular, Ionic e Capacitor no navegador, no emulador ou aparelho Android e no iPhone ou Simulator. Cada execução roda isolada, em uma sessão, a partir de uma branch ou com Live Reload da sua pasta.

Para quem desenvolve apps Angular, Ionic e Capacitor e precisa testar uma branch sem configurar o ambiente à mão.

![As partes do Runner: a janela e o Claude falam com o núcleo, que roda o navegador e os aparelhos](docs/guias/img/runner-partes.svg)

## O que ele faz

- Roda o projeto por ambiente, variante e plataforma: navegador, Android e iPhone.
- Live Reload: o app atualiza enquanto você edita os arquivos da sua pasta.
- Roda vários projetos juntos. Por exemplo, um micro-frontend local dentro do app principal, quando o outro projeto compatível está rodando.
- Mostra os logs da sessão: build, console do app e rede, como no DevTools. Você filtra por origem e nível.
- Espelha até dois celulares de verdade lado a lado, sem projeto nem sessão, para apresentar, comparar e gravar num vídeo só. Veja [Espelhar celulares](docs/guias/acompanhar/espelhamento.md).
- Aprende o caminho até as telas do seu app e fecha avisos conhecidos, para o agente chegar direto. Veja [Telas conhecidas](docs/guias/claude/telas-conhecidas.md).
- Instala o que falta quando consegue: Node do projeto, Android SDK, emulador, CocoaPods e runtime do Simulator.
- Corrige sozinho as falhas conhecidas e registra o que fez no log da sessão.
- Permite que o Claude inicie sessões, leia logs, abra requisições e valide uma história. Veja [Usar com o Claude](docs/guias/claude/claude.md).

Uma sessão, do código à primeira tela:

![O caminho de uma sessão: código, passos do projeto, build, aparelho e primeira tela](docs/guias/img/runner-caminho-da-sessao.svg)

Na tela da sessão:

![Onde fica cada coisa: cabeçalho, aparelho, Ambiente, Inspetor e Logs](docs/guias/img/runner-onde-fica-cada-coisa.svg)

## Requisitos

- Instalador (`scripts/install.sh`): macOS, em Apple Silicon ou Intel, com as Ferramentas de Linha de Comando do Xcode.
- Node.js 22 ou mais novo, com npm.
- Git.
- Internet. O código vem do GitHub e as dependências, do registro npm público.
- Se a sua rede ou os pacotes exigem VPN ou login num registro npm privado, conecte-se e faça o login (`npm login`) antes de instalar.

O que roda em cada sistema:

- macOS: navegador, Android, iPhone e Simulator.
- Windows e Linux: navegador e Android. iPhone e Simulator existem só no macOS, porque dependem do Xcode.

A validação em máquina real foi feita só no macOS. Para Windows e Linux, os caminhos e comandos de cada sistema são conferidos por testes, sem execução em máquina real, e não há instalador para eles.

Veja [Ferramentas deste computador](docs/guias/comecar/pre-requisitos.md).

## Instalar

```bash
git clone https://github.com/renanaribeiro91/mobile-runner.git mobile-runner
cd mobile-runner
scripts/install.sh
```

O script:

1. Confere macOS, Xcode, Git, Node e a versão exigida pelo projeto.
2. Instala as dependências com `npm ci`. Não é preciso rodar `npm install` antes.
3. Compila o app nesta máquina.
4. Instala o app na pasta Aplicativos (`/Applications/Mobile Runner.app`) e o abre. Se o seu usuário não pode gravar ali, usa `~/Applications`, a pasta Aplicativos dentro da sua pasta pessoal.
5. Guarda a instalação em `~/.mobile-runner`. Só o arquivo `install.json` é escrito ali pela instalação.

Mantenha a pasta do clone. As atualizações vêm dela.

Para instalar de novo, rode `scripts/install.sh` outra vez, de dentro da pasta.

Se a sua rede só deixa baixar pacotes por um espelho npm próprio, aponte para ele: `MR_NPM_REGISTRY=https://seu-espelho/npm/ scripts/install.sh`.

Opções do instalador:

| Variável | Para que serve | Padrão |
| --- | --- | --- |
| `MR_DATA_DIR` | Pasta de dados do app (projetos, variáveis, sessões). | `~/.mobile-runner` |
| `MR_APPS_DIR` | Pasta onde o app é instalado. | `/Applications` (sem permissão, `~/Applications`) |
| `MR_NPM_REGISTRY` | Outro registro npm para baixar as dependências. | registro público |

### Compartilhar com o time

O repositório é público: basta enviar o endereço `https://github.com/renanaribeiro91/mobile-runner` e os três comandos acima. Ninguém precisa de convite nem de conta no GitHub.

## Atualizar

As versões são as tags `vX.Y.Z` do repositório de onde você clonou. O app procura versão nova ao abrir e uma vez por dia; também dá para clicar em **Verificar** no rodapé do menu.

Quando há versão nova, o app mostra o aviso com **O que mudou** e o botão **Atualizar**. Ao clicar, ele compila a versão em segundo plano, enquanto você continua usando a atual, e reinicia. Não é preciso rodar nada no Terminal.

Com sessões em andamento, o botão espera até você pará-las.

A versão anterior é apagada ao concluir a atualização; para ter outra versão, instale-a pelo instalador.

## Primeiros passos

1. Abra o Mobile Runner.
2. Cadastre o projeto: escolha a pasta. O cadastro guarda a pasta, o nome e a branch padrão.
3. Veja a configuração do projeto na aba **Configuração**.
4. Abra **Nova sessão**, escolha o ambiente, a variante e a plataforma, e clique em **Iniciar**.

Guias: [Primeiros passos](docs/guias/comecar/primeiros-passos.md), [Cadastrar projeto](docs/guias/projetos/cadastrar-projeto.md), [Escolher ambiente](docs/guias/projetos/ambientes.md), [Executar no navegador](docs/guias/rodar/navegador.md).

## Configurar um projeto

Cada projeto tem uma configuração: o arquivo `.mobile-runner.json`, na raiz da branch. Ele descreve os ambientes e, para cada um, o script de cada plataforma. O que está escrito no arquivo é o que roda.

Você pode escrever o arquivo à mão ou montá-lo na aba **Configuração** do Runner. As duas formas geram o mesmo arquivo. Ao salvar pelo Runner, o arquivo é gravado na pasta do projeto. Commit e push são seus.

Exemplo mínimo:

```json
{
  "schemaVersion": 3,
  "environments": {
    "dev": { "name": "Desenvolvimento", "web": { "scripts": ["start"], "port": 4200 } },
    "prod": { "name": "Produção", "android": { "scripts": ["build:prod"], "flavor": "producao" } }
  }
}
```

- Os comandos são scripts do `package.json` da versão escolhida. A tela lista esses scripts.
- `variables` lista só os nomes. Os valores são preenchidos no Runner, por ambiente, na aba **Variáveis** do projeto (à mão ou com **Importar .env**), e ficam no cofre do Runner.
- `provides` e `requires` ligam projetos. **Rodar do seu código**, em **Nova sessão**, roda o projeto ligado junto, ou reaproveita o que já está rodando.
- Propriedade desconhecida é erro. O Runner mostra a linha e a correção.

Guia completo: [Configurar o projeto](docs/guias/projetos/arquivo-do-projeto.md). Todas as chaves: [Referência do arquivo do projeto](docs/referencia/contrato-do-projeto.md).

## Usar com o Claude

1. Abra **Agentes** no Runner.
2. Clique em **Conectar**. O estado muda para **Conectado**.
3. Em uma conversa nova do Claude Code, peça, por exemplo, "liste os projetos do Mobile Runner".

O Claude opera o Runner pelas ferramentas:

- `session_plan`: confere o que falta para iniciar uma sessão.
- `session_start`: inicia uma sessão.
- `session_summary`: mostra estado, prontidão, contagens, últimos erros e requisições com status 400 ou mais.
- `session_logs`: lê os logs, com filtros.
- `session_request`: abre uma requisição completa.
- `session_screenshot`: tira um print da sessão.
- `session_stop`: para a sessão.

O Claude só opera o Runner enquanto o app está aberto. Guia: [Usar com o Claude](docs/guias/claude/claude.md).

## Para quem mantém o Runner

Desenvolvimento:

```bash
npm ci
npm run dev
```

Verificações:

```bash
npm run typecheck
npm run lint
npm test
npm run test:integration
npm run test:ui
npm run build
```

Publicar uma versão:

```bash
npm run release
```

Use `-- --minor` ou `-- --major` para subir outra parte da versão. Use `-- --dry-run` para ver o que seria feito, sem alterar nada. Quando os testes já rodaram e você só quer publicar, use `npm run release:skip-tests`: confere o mesmo, mas pula o `test`.

Antes, escreva `release-notes.md` na raiz com o que muda para quem usa: só os títulos `### Novidades` e `### Correções` e itens `- ` curtos (até 160 caracteres), em linguagem de produto. São essas notas que aparecem em "O que mudou" no aviso de atualização e no `CHANGELOG.md`; o assunto dos commits nunca vira nota. A release se recusa a publicar sem o arquivo ou fora do formato, e o remove no commit da versão.

Antes de publicar, o script confere se a árvore está limpa e se a branch está igual ao remoto. Roda `typecheck`, `test` e `build`. Depois cria o commit `release: vX.Y.Z`, a tag anotada `vX.Y.Z` e envia o commit e a tag ao remoto, em um único push. É preciso ter permissão de push no repositório. Assim que a tag chega ao GitHub, quem instalou vê o aviso de atualização.

O app instalado procura versões novas no repositório do produto, o `repository.url` do `package.json`, não no remoto da pasta de onde foi instalado. Para mudar o repositório: troque o `repository.url`, publique essa versão no repositório atual e também no novo. Quem estiver em versão anterior recebe essa versão pelo endereço antigo e, a partir dela, passa a seguir o novo.

Guias de desenvolvimento: [Desenvolvimento](docs/desenvolvimento.md). Regras para agentes: [AGENTS.md](AGENTS.md).

## Documentação

- [Índice da documentação](docs/README.md)
- Começar: [Primeiros passos](docs/guias/comecar/primeiros-passos.md), [Instalar e atualizar](docs/guias/comecar/instalar-e-atualizar.md), [Ferramentas deste computador](docs/guias/comecar/pre-requisitos.md)
- Projetos: [Cadastrar projeto](docs/guias/projetos/cadastrar-projeto.md), [Arquivo do projeto](docs/guias/projetos/arquivo-do-projeto.md), [Projetos ligados](docs/guias/projetos/projetos-ligados.md)
- Rodar e acompanhar: [Live Reload](docs/guias/rodar/live-reload.md), [Navegador](docs/guias/rodar/navegador.md), [Android](docs/guias/rodar/android.md), [iPhone e simulador](docs/guias/rodar/iphone-e-simulator.md), [Sessões](docs/guias/acompanhar/sessoes-e-aparelhos.md)
- Referência: [Contrato do projeto](docs/referencia/contrato-do-projeto.md), [CLI](docs/referencia/cli.md)

## Problemas comuns

- **"Falta uma ferramenta necessária."** Veja **Ajustes** e as [ferramentas deste computador](docs/guias/comecar/pre-requisitos.md). Verifique de novo depois de corrigir.
- **"O Node que o projeto usa não está instalado."** Clique em **Instalar Node** em **Ajustes**.
- **"Não foi possível acessar o registro npm."** Confira a internet e tente de novo. Se o registro do projeto fica numa rede privada, conecte-se a ela.
- **"não foi possível verificar"** no rodapé do menu: o app não alcançou o GitHub. Confira a internet e clique em **Verificar**.
- **"O registro npm pede acesso."** Informe o token em **Ajustes**, em **Download das dependências (npm)**.
- **"O projeto mudou depois da verificação."** Volte a **Nova sessão** e clique em **Iniciar** de novo.

Lista completa, com o que verificar em cada caso: [Resolver problemas](docs/guias/problemas/problemas.md).
