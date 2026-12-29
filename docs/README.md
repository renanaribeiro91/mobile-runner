# Documentação

Esta pasta tem dois públicos. Os **guias** explicam como usar o Mobile Runner e são a mesma Ajuda que o aplicativo mostra, nos mesmos grupos e na mesma ordem. A **referência** e a **arquitetura** são para quem mantém o produto.

Cada guia segue o mesmo caminho: para que serve, antes de começar, passos com o resultado esperado, exemplo real, o que você vê na tela e o que fazer se der errado.

## Começar

- [Primeiros passos](guias/comecar/primeiros-passos.md): do Runner recém-aberto ao app rodando no navegador
- [Instalar e atualizar](guias/comecar/instalar-e-atualizar.md): colocar o Runner no Mac e mantê-lo em dia
- [Ferramentas deste computador](guias/comecar/pre-requisitos.md): ver e instalar o que o Runner precisa, e informar token e certificado

## Projetos

- [Cadastrar projeto](guias/projetos/cadastrar-projeto.md): dizer ao Runner qual pasta é um projeto
- [O que o Runner faz](guias/projetos/o-que-o-runner-faz.md): o que é seu e o que o Runner assume sozinho
- [Como o Runner funciona](guias/projetos/como-o-runner-funciona.md): as partes, o caminho de uma sessão e onde fica cada coisa na tela
- [Configurar o projeto](guias/projetos/arquivo-do-projeto.md): criar o `.mobile-runner.json` e escrever os scripts de cada plataforma
- [Propriedades do arquivo](guias/projetos/propriedades-do-arquivo.md): cada propriedade do `.mobile-runner.json`, com tipo, limite e exemplo
- [Escolher ambiente](guias/projetos/ambientes.md): trocar entre ambientes e preencher as variáveis de cada um
- [Projetos ligados](guias/projetos/projetos-ligados.md): rodar do seu código um projeto que o app usa (microfrontend, API)
- [Exemplos de projetos](guias/projetos/exemplos-de-projetos.md): cinco projetos fictícios com o arquivo inteiro: navegador, Ionic, vários ambientes, duas marcas e microfrontend

## Rodar

- [Executar no navegador](guias/rodar/navegador.md): rodar o app como página web
- [Executar no Android](guias/rodar/android.md): rodar num emulador ou num celular Android
- [Executar no iPhone e simulador](guias/rodar/iphone-e-simulator.md): rodar no simulador ou num iPhone, só no Mac
- [Live Reload e Branch](guias/rodar/live-reload.md): ver cada arquivo salvo no app na hora, ou rodar um commit fixo, e o que fica no aparelho
- [Instalar o app no aparelho](guias/rodar/instalar-no-aparelho.md): instalar uma Branch ou um .apk, .ipa ou .app sem sessão, com a compatibilidade conferida
- [Rede e VPN](guias/rodar/rede-e-vpn.md): o que precisa da rede da empresa e como o aparelho alcança o computador

## Acompanhar

- [Gerenciar sessões](guias/acompanhar/sessoes-e-aparelhos.md): a tela da sessão, os logs, parar, compartilhar e apagar sessões
- [Acompanhar o aparelho ao vivo](guias/acompanhar/ver-aparelho-no-runner.md): ver a tela do aparelho, capturar e gravar
- [Espelhar celulares](guias/acompanhar/espelhamento.md): até dois celulares lado a lado, sem projeto nem sessão, para apresentar, comparar e gravar

## Claude

- [Usar com o Claude](guias/claude/claude.md): deixar o Claude rodar e investigar seus apps
- [O que pedir ao Claude](guias/claude/claude-ferramentas.md): o que o agente sabe fazer, com pedidos de exemplo
- [Receitas com o Claude](guias/claude/claude-receitas.md): pedidos prontos para copiar, do bug ao ticket
- [O que o agente lembra do app](guias/claude/telas-conhecidas.md): salvar o caminho até uma tela e fechar avisos do app sozinho
- [Habilidades do Copiloto](guias/claude/copiloto.md): o que pedir e como cada habilidade responde, com exemplos

## Problemas comuns

- [Resolver problemas](guias/problemas/problemas.md): o que fazer quando uma mensagem ou um sintoma aparece

## Referência e arquitetura

Para detalhes técnicos, veja a [CLI](referencia/cli.md), o [arquivo do projeto](referencia/contrato-do-projeto.md), os [manifestos](referencia/manifestos.md), [dados e segurança](referencia/dados-e-seguranca.md), o [IPC](referencia/ipc.md), o [MCP](referencia/mcp.md) e o [tema](referencia/tema-e-tokens.md). As regras que toda mudança segue são [arquitetura](regras/arquitetura.md), [causa e efeito](regras/causa-e-efeito.md), [desempenho](regras/desempenho.md) e [conexão com aparelhos](regras/conexao-com-aparelhos.md). A [visão geral](arquitetura/visao-geral.md) e as [decisões](arquitetura/espinha.md) descrevem a arquitetura, e o [estado do produto](operacao/status.md) mostra como conferir cada capacidade.
