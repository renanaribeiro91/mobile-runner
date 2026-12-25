# Telas do Mobile Runner

Inventário do que a pessoa vê em cada tela, conferido em `ui/src` e nas capturas finais do fechamento (`.godmode/runs/fechamento/screens/final-*.png`, tema claro e escuro, 1280 e 360 px). A regra de clareza está em [EXPERIENCE.md](EXPERIENCE.md): todo elemento diz o que é, para que serve ou o que acontece ao clicar. Os guias em `docs/guias` usam exatamente estes rótulos.

## 1. Casca do app

- Barra lateral, nesta ordem: **Nova sessão**, **Sessões**, **Espelhamento**, **Projetos**, **Agentes**, **Ajustes**, **Ajuda**. O item Ajustes leva um contador de itens bloqueantes.
- Rodapé da barra: três botões de ícone para o tema (**Tema escuro**, **Tema claro**, **Tema automático (segue o sistema)**) e "Versão N".
- Cada página tem um título (h1) e uma frase de descrição. Link "Ir para o conteúdo" no início.
- **Banner de atualização** no topo da área principal: "Nova versão X disponível." com **Atualizar**; "Pare as sessões em andamento para atualizar." quando há sessão; "Atualizando… o Runner vai reiniciar."; depois "Atualizado para a versão X." Em falha, **Tentar de novo**. **Fechar aviso** dispensa.

## 2. Nova sessão

Descrição: "Escolha o projeto e onde rodar."

- Sem projetos: "Nenhum projeto ainda" e **Adicionar projeto**.
- Campos, nesta ordem: **Projeto**, **Rodar em** (Navegador, Android, iPhone no Mac), **Ambiente** e **Variante** (só quando o projeto tem mais de uma opção; a dica da variante explica flavor e scheme), **Código** (**Live Reload** ou **Branch**), **Versão** (lista com busca de branches, tags e SHA, só em Branch), **Rodar junto com**, **Aparelho**, **Instalar no perfil** (**Trabalho** ou **Pessoal**, só no Android com perfil de trabalho).
- Botão principal **Iniciar {Projeto}**: verifica e, estando tudo certo, inicia e abre **Sessões**. Durante o trabalho mostra "Verificando…" ou "Iniciando…".
- Resultado: "Falta 1 item" ou "Faltam N itens"; lista **Verificações** com estado (**Pronto**, **Atenção**, **Falta**), explicação e a ação do item (**Instalar Node 24**, **Abrir Ajustes**, **Informar valor**, **Usar a local** e similares); itens prontos recolhidos em **Verificações ok**.

## 3. Sessões

Descrição: "Acompanhe execuções, abra resultados e consulte os logs de cada sessão."

- Vazio: "Nenhuma sessão ainda" com **Iniciar sessão** (ou **Cadastrar projeto** quando não há projeto).
- Com uma sessão aberta, a barra traz o seletor **Sessão** (projeto · ambiente · plataforma · estado); **Todas as sessões** mostra a lista inteira (uma linha por sessão), a busca **Buscar sessão**, por projeto, branch, versão ou ambiente e **Sessões anteriores (N)** recolhido; escolher uma linha volta para a sessão. A sessão aberta cabe na janela de 1280×800 sem rolar a página.
- A lista (em **Todas as sessões**) é compacta: uma linha por sessão com projeto e ambiente, plataforma, estado (**Iniciando**, **Em execução**, **Parando**, **Parada**, **Falhou**, **Concluída**, **Bloqueada**, **Não executada**) e quando iniciou. Selecionar uma linha abre a sessão.
- A sessão aberta tem três lugares, cada ação uma vez. Cabeçalho (a sessão): seletor, código (branch · commit, com a mensagem no detalhe), selo do Live Reload, **Abrir**, **Parar** (direto; só pergunta **Parar esta sessão?**, com **Parar sessão**, quando outra sessão a usa, há gravação em andamento ou compartilhamento na rede local) ou **Iniciar novamente**, e **Mais ações** (**Juntar evidências para o ticket**, **Copiar endereço**, **Mostrar o app na pasta**, **Desligar o emulador**). Junto ao estado fica a frase de detalhe (por exemplo "Abrindo a tela…", "Pronto no navegador"); **Ver erros** aparece quando o app falha ao carregar. Junto da tela do aparelho (o aparelho): o estado da imagem e, na barra de baixo, as teclas e, separados por um traço, os ícones **Capturar a tela** e **Gravar a tela**. Abas (a observação): **Logs**, **Inspetor**, **Aparelho e rede** e **Desempenho**.
- Enquanto a sessão se prepara, uma linha discreta mostra a etapa: **Copiar código**, **Dependências**, **Preparar**, **Iniciar**.
- O aparelho (espelho do iPhone, Android, Simulator) fica numa área grande com a proporção dele, ao lado dos logs em telas largas e acima deles em 360 px. O painel de logs tem altura fixa e não encolhe com poucos logs; a barra dele tem **Mostrar**, busca e o menu.
- Abaixo do seletor: branch e commit, depois o estado e o Live Reload. Os dados para o suporte abrem o arquivo de **Salvar logs**.
- **Compartilhar na rede local**: **Abrir link**, QR code do link temporário, validade e **Parar compartilhamento**.

### Logs

- Cabeçalho "Logs de {projeto} · {ambiente}", filtros **Tudo**, **Avisos e erros (N)**, **Só erros (N)**, **Origem** (Todas as origens, App, Build, Runner e outras, só quando há mais de uma), **Buscar nos logs**.
- O log segue o fim; ao rolar para cima aparece **Ir para o fim** (ou o número de novas linhas); linhas repetidas viram uma linha com contador (×N); **Copiar linha**; botão **Salvar logs** na barra, que avisa **Salvo em** a pasta, com **Mostrar na pasta**.
- Estados: "Carregando logs…", "Aguardando os primeiros logs…", "Nenhum log para estes filtros.", "Nenhum log contém esse texto.".

### Tela do aparelho

- Android: **Tela do aparelho** com **Ao vivo**, toque, arraste e teclado; **Voltar**, **Início**, **Apps recentes**; **Capturar a tela** e **Gravar a tela** (que vira **Parar gravação**); **Desligar emulador**; **Reconectar** quando a transmissão termina; **Sem vídeo** quando o computador não grava.
- iPhone e Simulator: **Ver aqui** (Simulator) ou **Ver o iPhone aqui**; "Para interagir, use a janela do simulador."; mesmos botões de captura e gravação.

## Espelhamento

Descrição: "Veja a tela dos seus celulares aqui, lado a lado, para comparar, apresentar ou gravar."

- Só celular de verdade, sem projeto nem sessão; até dois ao mesmo tempo.
- Sem celular na tela: **Escolha um celular**, com um cartão por aparelho encontrado (nome inteiro, USB ou Wi-Fi, **Espelhar**, ou o que falta fazer nele); "Procurando celulares…" enquanto procura; os passos do Android e do iPhone quando não acha nenhum; **Procurar de novo** e **Como preparar o celular**.
- Com celular: a tela na altura da janela, nome, estado e **Remover** em cima; **Colocar outro ao lado** no lugar vazio; **Trocar os lados** (com dois), **Capturar**, **Gravar** e **Apresentar** no topo.

## 4. Projetos

Descrição: "Cadastre projetos e ajuste ambientes, variáveis e pipeline de cada um."

- **Lista:** **Adicionar projeto** (abre o seletor de pasta do sistema; **Informar o caminho** abre **Pasta do projeto** com **Adicionar**), **Projetos cadastrados** com **Abrir {projeto}**. Projeto cuja pasta sumiu aparece com a frase do problema, **Escolher a nova pasta** e **Remover**.
- **Qual app?**: quando a pasta tem mais de um aplicativo, cada opção mostra "Roda em …"; **Adicionar** e **Cancelar**. Falha mostra a frase e **Escolher outra pasta**.
- **Página do projeto:** **Todos os projetos**, nome, **Nova sessão** e menu **Mais ações** com **Remover projeto** (confirmação **Remover este projeto?**). Quatro abas em "Seções do projeto":
  - **Visão geral:** onde roda, pasta (**Mostrar na pasta**, **Detalhes do projeto**), **Ligações** (**Fornece**, **Requer**, **Opcional**, endereço fixo), e o bloco de requisitos: "Pronto para rodar" ou "Falta: …", itens verificados, **Tentar de novo** se a verificação falhar.
  - **Configuração:** **Versão** no topo; o `.mobile-runner.json` num editor (modelo pronto sem arquivo), **Salvar no projeto** / **Criar configuração** e **Desfazer alterações**; erro de sintaxe com linha e coluna; só leitura fora da branch da pasta; **Valores das variáveis** abaixo.

## 5. Claude

Descrição: "Peça ao Claude para rodar e investigar seus apps."

- Estado do Claude Code: **Não instalado** (com **Ver como instalar**), **Não conectado**, **Conectado**, **Desatualizado**.
- Botões **Conectar**, **Desconectar**, **Atualizar conexão**.
- Aviso "Deixe o Mobile Runner aberto enquanto o Claude trabalha."

## 6. Ajustes

Descrição: "Ferramentas, registro npm e espaço em disco deste computador."

- "N de M prontos" e **Verificar de novo**.
- Grupos **Para rodar no navegador**, **Para rodar no Android**, **Para rodar no iPhone** (Mac) e **Rede e segurança**. Cada item mostra estado e a ação: **Instalar Node N**, **Instalar Java**, **Instalar Android SDK**, **Instalar emulador Android**, **Instalar CocoaPods**, **Instalar Git**, **Instalar simulador do iPhone**, **Informar token**, **Verificar de novo** (certificado da empresa, que a TI instala), **Liberar espaço** ou **Ver como instalar**. A instalação mostra o andamento e **Cancelar**; Android SDK pede **Aceitar e instalar** depois de **Ler os termos completos**.
- Blocos recolhidos: **Download das dependências (npm)** (token no cofre do sistema), **Certificado da empresa**, **Liberar espaço** (confirmação "Não dá para desfazer.").

## 7. Ajuda

- Índice em grupos (**Começar**, **Projetos**, **Rodar e acompanhar**, **Claude**, **Problemas comuns**) com 20 guias; **Buscar nos guias** ("Nenhum guia encontrado."); **Anterior** e **Próximo**; o guia do iPhone só aparece no Mac.
- Blocos de código dos guias têm **Copiar** ("Exemplo copiado.").

## 8. Mensagens compartilhadas

- Todo erro mostra a frase do catálogo (`src/shared/domain/errors/error-messages.mjs`), nunca o código; o código fica no log da sessão e no MCP.
- Confirmações destrutivas usam o verbo da ação (**Parar sessão**, **Remover projeto**, **Liberar espaço**) e **Cancelar**.
- Sucesso é uma frase curta em linha ("Projeto adicionado.", "Salvo.", "Salvo em .mobile-runner.json da branch …").
