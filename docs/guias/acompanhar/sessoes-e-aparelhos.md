# Gerenciar sessões

## Para que serve

Uma sessão é uma execução de um projeto, num ambiente e numa plataforma. A tela **Sessões** existe para você acompanhar essa execução do começo ao fim: ver o andamento, abrir o app, ler os logs, parar, repetir, compartilhar e apagar.

Um log é uma linha que o Runner, o build ou o app escreve sobre o que está acontecendo. Os logs ficam guardados na pasta da sessão, dentro da pasta de dados do Runner, até você excluir a sessão.

## Antes de começar

Tenha ao menos uma sessão iniciada: veja [Executar no navegador](../rodar/navegador.md) ou [Executar no Android](../rodar/android.md).
<!--mac-->
No Mac, veja também [Executar no iPhone e simulador](../rodar/iphone-e-simulator.md).
<!--/mac-->

## Passos

### Conhecer a tela da sessão

A tela de uma sessão em andamento tem três áreas, e cada assunto fica numa só delas. O diagrama completo está em [Como o Runner funciona](../projetos/como-o-runner-funciona.md).

1. Leia o cabeçalho, no topo. Resultado esperado: ele traz a sessão: projeto, código (branch e commit, ou a branch ou tag testada), o selo **Live Reload** (ou **Branch no Runner**, em Testar uma branch) quando existe e o botão **Parar**. **Abrir** e **Iniciar novamente** também ficam ali, conforme o estado.
2. Olhe o aparelho, ao lado da tela dele. Resultado esperado: ficam o nome, o tipo (**Emulador**, **Simulador** ou **Aparelho físico**), a tela ao vivo e, na barra abaixo dela, as teclas do aparelho e, separados por um traço, os ícones **Capturar a tela** e **Gravar a tela**. Em uma sessão de navegador não há painel de aparelho: os mesmos ícones ficam na barra de endereço.
3. Escolha uma aba de observação, abaixo do aparelho. Resultado esperado: **Logs** mostra tudo numa lista só; **Inspetor** lê elementos, armazenamento e store do app; **Aparelho e rede** muda rede, localização, tema, fonte e tamanho de tela; **Desempenho** mede memória e tempo de tela. As abas de observação só ficam ativas enquanto o app roda. Se um agente usou a sessão, aparece também **Tokens**, que fica depois que ela termina.

### Acompanhar uma sessão

1. Abra **Sessões**. Resultado esperado: as sessões em andamento aparecem no topo, com projeto, ambiente, plataforma, estado e horário de início, mais o tempo decorrido. As encerradas ficam em **Sessões anteriores**, com a quantidade entre parênteses. Sem nenhuma sessão, a tela diz “Nenhuma sessão ainda” e oferece **Iniciar sessão**.
2. Clique numa sessão. Resultado esperado: abre o espaço da sessão: o cabeçalho com a sessão (código, Live Reload e **Parar**), as etapas (enquanto prepara), o aparelho com a tela dele e, ao lado, as abas **Logs**, **Inspetor**, **Aparelho e rede** e **Desempenho**. O seletor **Sessão** troca de sessão, e **Todas as sessões** volta à lista. Quando você inicia uma sessão nova, ela abre sozinha.
3. Leia o estado. Resultado esperado: o texto principal é um destes.

| Estado | Quer dizer |
| --- | --- |
| **Iniciando** | O Runner copia o código, instala e prepara. Com Live Reload num aparelho, ele ainda espera até 60 segundos pelo primeiro pedido do app. |
| **Em execução** | O servidor está no ar ou, num aparelho, o app está aberto nele. Antes disso o estado mostra a etapa (**Abrindo o app**, **App gerado**). |
| **Parando** e **Parada** | Você pediu para parar, e depois a parada terminou. |
| **Falhou** | Algo impediu a sessão. A mensagem da causa aparece em vermelho, abaixo da barra. |
| **Concluída** | A sessão terminou sozinha, sem erro. |

4. Leia as linhas abaixo do seletor de sessão. Resultado esperado: a primeira mostra a branch e o commit de uma sessão de Live Reload; a segunda conta em que ponto a sessão está. **Abrindo a tela…** quer dizer que o servidor respondeu e o Runner confere a tela. **Pronto no navegador** e **Tela carregada** dizem que a tela carregou, no navegador e no aparelho. **Aberto no** seguido do nome do aparelho diz onde o app abriu. “App gerado — instale ou abra num aparelho” diz que o app foi gerado, mas não abriu. Quando o app avisa algo ao carregar, aparece também a contagem, como "2 avisos do app".
5. Durante a preparação, olhe a lista de etapas. Resultado esperado: **Copiar código**, **Dependências**, **Preparar** e **Iniciar** avançam em ordem, e a etapa atual fica marcada. A lista some quando a sessão fica pronta.

A lista se atualiza sozinha. **Tentar de novo** aparece se a leitura falhar.

### Usar o cabeçalho e as abas

Para só mostrar um celular, sem rodar projeto, não abra sessão: use **Espelhamento** ([Espelhar celulares](espelhamento.md)).

1. Clique em **Abrir** para abrir o app web numa janela do Runner. Resultado esperado: o app carrega, e o console e as requisições dele entram nos logs ([Executar no navegador](../rodar/navegador.md)).
2. Abra **Mais ações** e clique em **Copiar endereço**. Resultado esperado: aparece “Endereço copiado.” e o endereço do app vai para a área de transferência.
3. Use **Capturar** e **Gravar**: nos ícones da barra abaixo da tela do aparelho, quando a sessão tiver aparelho, ou na barra de endereço, na sessão de navegador. Resultado esperado: o aviso **Salvo em** com a pasta e **Mostrar na pasta**. Com **Salvar passo a passo com o vídeo** ligado, sai também um arquivo com cada toque, o minuto, as chamadas e os erros. No navegador, o vídeo é da janela da sessão, mesmo atrás de outras janelas. Veja também [Acompanhar o aparelho ao vivo](ver-aparelho-no-runner.md).
4. Para encerrar uma sessão ativa, clique em **Parar**. Ele para direto, os logs ficam, o app que a sessão instalou sai do aparelho, também quando a sessão falha na partida depois de instalar (o log diz que foi removido; só o que a tela **Instalar** instala fica) e o emulador ou simulador que o Runner ligou para a sessão é desligado, se nenhuma outra sessão o usa; a pergunta **Parar esta sessão?** só aparece quando outra sessão usa esta, há uma gravação em andamento ou o compartilhamento na rede local está ligado, e diz qual deles: confirme em **Parar sessão**. Resultado esperado: o servidor do projeto para e o estado muda para **Parando** e depois **Parada**. O aparelho continua ligado. Com Live Reload, o app fecha no aparelho, porque roda a partir deste Mac. Com uma Branch, o app continua instalado e funcionando, e só os logs param de chegar. Um aparelho que você ligou por conta própria e um celular físico ficam como estão.
5. Num emulador, clique em **Mais ações** e em **Desligar o emulador**. Resultado esperado: o aparelho virtual desliga, e a próxima sessão liga de novo.
   Para ver o emulador ou o Simulador numa janela própria, clique em **Abrir fora do Runner**, junto das teclas do aparelho. No Simulador abre na hora; no emulador o Runner avisa que ele reinicia com janela e que o app é instalado de novo, e só reinicia depois de você confirmar.
6. Para repetir uma sessão encerrada, clique em **Iniciar novamente**. Resultado esperado: aparece “Verificando as mesmas escolhas…”, o Runner confere tudo de novo e inicia. Se algo impedir, a tela mostra o motivo, e você resolve em **Nova sessão**.
7. Quando existir um app gerado, clique em **Mais ações** e em **Mostrar o app na pasta**. Resultado esperado: a pasta do arquivo abre.

### Levar a sessão para um ticket

Serve para qualquer sessão, rodando ou encerrada.

1. Capture a tela ou grave o que quer mostrar (passo 3 acima). Resultado esperado: a imagem e o vídeo ficam guardados com a sessão.
2. Clique em **Mais ações** e em **Juntar evidências para o ticket**. Resultado esperado: aparece **Texto do ticket copiado**, com a lista do que anexar.
3. Cole o texto na descrição do ticket e complete com o que você esperava que acontecesse. Resultado esperado: a descrição já traz projeto, branch, commit, ambiente, aparelho, os erros e as chamadas que falharam, com CPF, telefone e e-mail cobertos.
4. Clique em **Mostrar na pasta** e anexe `resumo.md`, `capturas` e `videos`. Resultado esperado: a pasta abre. Não anexe `logs.md` nem `requisicoes`: eles trazem as chamadas completas do app, com tokens e dados pessoais.

Veja um exemplo do texto em [Runner Copiloto](../claude/copiloto.md).

### Usar as outras abas: Inspetor, Aparelho e rede e Desempenho

Estas três abas só funcionam enquanto o app roda. Com a sessão parada, o Inspetor mostra “O inspetor só lê uma sessão em execução.” e só os logs ficam.

1. Abra **Inspetor**. Resultado esperado: aparecem três painéis. **Elementos** mostra a estrutura da página e o CSS (as regras de aparência) de cada elemento. **Armazenamento** mostra o que o app guarda. **Store** mostra as ações do estado do app (NgRx ou Redux). Com a tela do aparelho ao lado, o botão **Selecionar** deixa você clicar num elemento na imagem para achá-lo em **Elementos**.
2. Em **Armazenamento**, escolha **localStorage**, **sessionStorage** ou **Cookies**. Resultado esperado: a tabela lista chave e valor (nos cookies, nome, valor, domínio e caminho). No localStorage e no sessionStorage, **Adicionar** grava uma chave nova e cada linha tem **Editar** (abre o valor inteiro) e **Apagar**; os cookies e os bancos são só de leitura. Em **IndexedDB** e **SQLite**, abra um banco e escolha uma tabela; em SQLite, escreva um `SELECT` em **Consulta SELECT** e clique em **Executar**. A leitura é só de consulta, sobre uma cópia. Páginas de 100 linhas, com **Anteriores** e **Próximas**, e **Atualizar** lê de novo.
3. Em **Store**, clique numa ação da lista. Resultado esperado: aparecem **O que mudou** e **Estado depois da ação**. Sem store no app, a aba diz “Nenhum store conectado”.
4. Abra **Aparelho e rede**. Resultado esperado: a aba lista o que o aparelho aceita, em grupos; um ajuste que a plataforma não tem aparece como **Não disponível** seguido da plataforma, por exemplo **Não disponível no navegador**. Os grupos são **Rede** (**Sem rede**, **Lenta**, que age como 3G, **Normal**, Wi-Fi e dados móveis), **Localização** (**Latitude**, **Longitude**, **Aplicar**, **Remover**; colar "latitude, longitude" no campo **Latitude** preenche os dois), **Texto e giro** (fonte **Pequena**, **Normal**, **Grande**; **Em pé** e **Deitado**), **Simular** (**Notificação**, **Biometria ok**, **Biometria negada**), **App** (**Reiniciar** e a escolha de permissão com **Conceder**, **Retirar** e **Restaurar**) e **Dados do app** (**Limpar dados**, **Desinstalar**). Na web, o grupo **Tela** traz o tamanho da página ([Executar no navegador](../rodar/navegador.md)). Um botão desabilitado diz o motivo ao passar o mouse.
5. Para uma ação que apaga, como **Limpar dados**, confirme o diálogo. Resultado esperado: o diálogo avisa “Isto apaga dados do app neste aparelho e não dá para desfazer.” e só executa depois da sua confirmação.
6. Abra **Desempenho**. Resultado esperado: a aba mede a página a cada 2 segundos e mostra **Memória em uso**, **Nós do DOM**, **Listeners**, o tempo em scripts e em layout, o carregamento da página, a primeira pintura, os recursos e os quadros por segundo, com uma curva da memória; o que o aparelho não informa aparece como —. **Coletar lixo** (onde o aparelho permite) libera a memória que o app não usa mais, para você ver o que ele realmente guarda.

Exemplo: o app fica lento depois de abrir o carrinho dez vezes. Meça **Memória em uso** em **Desempenho**, abra e feche o carrinho dez vezes, clique em **Coletar lixo** e meça de novo. Se o número só sobe, o app guarda memória que não devolve, e vale anexar essas medidas ao ticket.

### Ver quantos tokens o agente gastou na sessão

A aba **Tokens** aparece quando o Claude usa a sessão pelo Runner e continua lá depois que ela termina.

1. Abra **Tokens**. Resultado esperado: no topo, o que foi enviado ao Claude, o que veio do cache (custa uma fração do que é enviado), o que ele escreveu e quantos pedidos fez. Abaixo, o mesmo gasto por ação, por agente (se houve mais de um) e por skill (se alguma foi usada).
2. Deixe a aba aberta enquanto o agente trabalha. Resultado esperado: os números sobem a cada pedido.

Os valores são os que o Claude Code registra neste computador a cada pedido, também quando ele passa por um proxy da empresa. Nada é estimado: se o proxy não informa o gasto de um pedido, a aba diz quantos ficaram fora da soma. O Runner lê só os números, nunca a conversa.

Entram na conta os pedidos que usaram a sessão e os que leram a resposta dela. O que o Claude fez fora do Runner, como ler código, não entra.

<!--mac-->
Num iPhone, o Inspetor lê elementos, armazenamento e store, mas não tem depurador: a aba diz isso. Os cookies HttpOnly aparecem em Armazenamento quando o Runner lê o Web Inspector do aparelho (no Simulador sempre; no iPhone, com o cabo); sem ele a aba lista só os que o JavaScript da página alcança e diz o que fazer.
<!--/mac-->

### Ler e filtrar os logs

Cada evento é uma linha, com hora, origem e gravidade. Erro e aviso ganham um ícone.

- **Runner**: o que o Runner fez, como copiar o código e escolher o endereço do aparelho.
- **Build**: a saída da instalação das dependências e da compilação.
- **App**: o console do app.
- **Rede**: as requisições do app, uma linha por pedido.
- **Agente**: o que o Claude fez na sessão ([Usar com o Claude](../claude/claude.md)).
- **Analytics** e **Android**: eventos desses tipos, quando existirem.
<!--mac-->
- **iPhone**: eventos do iPhone, quando existirem.
<!--/mac-->
- **Erros**, **Avisos**, **Info** e **Depuração**: os níveis, do mais grave ao mais detalhado.

Os logs de build mostram uma linha por tarefa do build nativo: uma tarefa repetida vira contagem, avisos iguais ficam agrupados, o erro aparece em destaque e o tempo total vai ao fim. A saída original completa fica em `native-step-N.raw.log`, na pasta da sessão, com os segredos redigidos.

<!--mac-->
No iPhone, o Runner baixa o xcbeautify (licença MIT, sem Homebrew) para deixar a saída legível; sem rede, o log sai no formato normal.
<!--/mac-->

Uma requisição respondida pelo service worker aparece uma vez, marcada **via service worker**. Mensagens repetidas do service worker viram uma linha com contagem. O registro completo fica na evidência e no MCP.

1. Olhe as linhas durante a preparação. Resultado esperado: as linhas do Runner e do Build ficam agrupadas por etapa, como **Copiar o código**, **Dependências** e **Compilar**. Cada grupo mostra a quantidade de linhas e quanto a etapa levou. A etapa em andamento e a que falhou ficam abertas; as concluídas ficam fechadas, e um clique abre ou fecha.
2. Leia uma linha de texto. Resultado esperado: aparece a primeira linha da mensagem e, quando há mais, algo como **+3 linhas**. Mensagens iguais em sequência viram uma linha com o contador, como ×3.
3. Clique na linha. Resultado esperado: abre ao lado da lista um painel com o detalhe (a lista e o aparelho continuam usáveis), e a linha fica marcada. As setas para cima e para baixo trocam o evento, **Esc** ou o X fecham e, se a área for estreita, o painel ocupa a largura e aparece **Voltar à lista**. O painel mostra a mensagem inteira, o código do problema (se houver) e os botões de copiar. Um objeto do console aparece inteiro, como uma árvore em que cada objeto abre até as suas chaves, com **Mostrar mais** quando é grande. Um erro mostra a **Pilha de chamadas**.
4. Use os botões de copiar do painel. Resultado esperado: o botão de cada campo copia só o valor e todos mostram um visto por 2 segundos. Passe o mouse sobre o campo para vê-lo. Ao lado dele há mais dois botões: **Mostrar só isso** e **Esconder isso**. Cada um vira uma etiqueta acima da lista, como **Só Nível: Erro** ou **Sem Origem: App**, que se remove com um clique.

| Botão | Copia |
| --- | --- |
| **Copiar mensagem** | A mensagem do evento. |
| **Copiar com a pilha** | A mensagem e as chamadas que a geraram (só quando há pilha). |
| **Copiar objeto** | O objeto do console em JSON. |
| **Copiar tudo** | O evento inteiro, campo e valor (repetidas: todas as ocorrências). |
| **Copiar** (rede) | Abre a lista: **Copiar cURL** (no formato do terminal do seu sistema: Mac e Linux, ou Windows), **Copiar como fetch**, **Copiar URL**, **Copiar resposta**, **Copiar requisição**, **Copiar requisição e resposta** e **Copiar tudo**. Funciona pelo teclado: setas, Home, End e Esc. |

5. Filtre pelos botões acima da lista. Resultado esperado: uma fileira de botões de **Nível** e outra de **Origem** (quando a sessão tem mais de uma), com um botão para cada opção. O número em cada botão é o que você veria ao escolhê-lo, já com o outro grupo e a busca aplicados: ao escolher **Rede**, os níveis contam só a Rede. Uma linha de resumo diz o que está na lista, por exemplo **Logs · Rede · Erros — 12 linhas**; com 1.000 linhas ou mais, ela avisa que a lista mostra as últimas 1.000. Os grupos e o resumo ficam na tela enquanto a sessão tem logs, mesmo com o app recarregando ou a sessão terminando. Escolha vários para somar, e escolha **Erros** para ver só o que deu errado. **Limpar filtros** volta a tudo. Com filtro ativo, os grupos de etapa ficam abertos.
   Duas fontes que registram o tempo todo ficam fora da lista por padrão: o log do sistema do aparelho (**Nativo**) e as chamadas de plugin do Capacitor que aparecem em **App** (as linhas “native” e “result” de cada plugin). Os erros delas aparecem sempre, e o resto do **App** continua à vista. Para ver tudo, marque **Nativo** ou **App**, escolha um nível ou busque um texto. Ao salvar, tudo vai junto.
6. Digite em **Buscar nos logs**. Resultado esperado: a lista mostra só as linhas que contêm o texto, com o trecho destacado. Quando nada corresponde, aparece “Nenhum log contém esse texto.”
7. Em uma linha de **Rede**, leia a linha fechada. Resultado esperado: aparecem o método, o endereço, o servidor, o status, a duração e o tamanho. Um pedido sem resposta mostra “sem resposta”, e um que falhou, “falhou”.
8. Abra a linha de **Rede**. Resultado esperado: o detalhe mostra o método, o endereço, o status, a duração e o tamanho, e quatro blocos: **Cabeçalhos da requisição**, **Cabeçalhos da resposta**, **Enviado** e **Resposta**. Cabeçalhos são informações extras que acompanham o pedido e a resposta. Cada conteúdo abre no seu melhor formato, como o botão `{}` do navegador: JSON como árvore, XML, HTML, JavaScript e CSS indentados, formulário e parâmetros do endereço como tabela, Base64 com o tamanho. **Formatado** mostra isso e **Original** mostra o conteúdo como veio; **Copiar conteúdo** copia o que estiver na tela. Conteúdo grande (acima de 200 KB) abre como veio e formata no clique; acima de 2 MB só há o original. **Salvar arquivo** grava um conteúdo que não é texto. Quando o aparelho não entrega o conteúdo, o bloco diz “Conteúdo não disponível”.
9. Role para cima para ler com calma, ou deixe o mouse sobre a lista. Resultado esperado: as linhas novas continuam entrando, mas a lista não anda sozinha e mostra o número de novas linhas; nada some do topo enquanto você lê. Ao clicar em **Ir para o fim**, ou ao tirar o mouse, ela volta a seguir o fim.
10. Clique em **Salvar logs**, na barra dos logs. Resultado esperado: aparece **Salvo em** com a pasta `recordings` e o botão **Mostrar na pasta**; o arquivo é um Markdown (`.md`) que se chama projeto, branch, `logs` e a data e hora, com as linhas que estão na lista, respeitando os filtros e a busca. O arquivo começa com projeto, variante, ambiente, plataforma, aparelho e versão do sistema, tipo (Live Reload ou Branch), versão do app, branch pedida, início, branch, autor e mensagem do commit, versão do código (SHA), código do problema (se houver), app gerado e o identificador da sessão: é o arquivo para mandar ao suporte. Depois do cabeçalho vêm as seções Resumo, Erros, Rede (tabela com link para o detalhe de cada requisição, com cabeçalhos e conteúdo completos), Console e Ações do agente; o que está vazio não aparece, e JSON vem formatado em bloco de código.

A tela mostra até as últimas 1.000 linhas; com busca ou filtro ativo, avisa que eles valem para essas linhas. **Salvar logs** leva a sessão inteira, desde a primeira linha, com os mesmos filtros.

Se a sessão falhar, a mensagem em vermelho traz o botão **Ver erros**, que deixa só **Erros** nos logs.

### Fechar o Runner com sessão em andamento

Se você fechar o Runner com sessões rodando, uma pergunta aparece: `Há uma sessão em andamento.` (ou `Há N sessões em andamento.`, com a quantidade), com o aviso `Fechar o Runner para as sessões e o app que roda nelas.` **Cancelar** mantém tudo aberto, e **Fechar e parar** encerra as sessões. Se o núcleo do Runner parar de responder, a tela avisa “O Runner parou de responder e as sessões foram encerradas.” e oferece **Reabrir o Runner**.

### Compartilhar uma sessão do navegador

Compartilhar existe para outra pessoa, na mesma rede, ver o seu app sem instalar nada.

1. Numa sessão web em execução, clique em **Compartilhar na rede local**. Resultado esperado: aparecem **Abrir link**, um QR code, que é um quadrado de pontos que o celular lê com a câmera, e **Válido até** o horário em que o link expira.
2. Envie o link a quem está na mesma rede. Resultado esperado: a pessoa abre o app no navegador dela. Cada aparelho que abre o link fica autorizado. Quem tentar sem o link recebe “Link de compartilhamento inválido ou expirado.”
3. Clique em **Parar compartilhamento** quando terminar. Resultado esperado: o link deixa de funcionar. Ele também expira em 30 minutos e quando a sessão termina.

Quem tiver o link acessa o aplicativo: compartilhe só com pessoas autorizadas. O endereço do link é escolhido como o do Live Reload: veja [Rede e VPN](../rodar/rede-e-vpn.md).

### Apagar sessões antigas

1. Em **Sessões anteriores**, marque as sessões com as caixas ou use **Selecionar todas**. O campo **Buscar por projeto, branch, versão ou ambiente** filtra a lista. Resultado esperado: aparece o botão **Excluir (N)**, com a quantidade marcada.
2. Clique em **Excluir** com a quantidade entre parênteses (por exemplo, **Excluir (2)**) e confirme em **Excluir**. Resultado esperado: a pasta e os logs das sessões são apagados. As capturas salvas e o app instalado no aparelho continuam.
3. Se uma sessão não foi apagada, leia o aviso. Resultado esperado: sessão em andamento fica e a tela diz “Pare a sessão antes de excluir”; sessão que o Runner não conseguiu confirmar que parou também fica, com um aviso e o botão **Verificar de novo**, que lê os processos de verdade e libera a exclusão quando eles já terminaram. Uma sessão em **Não parou** tem **Tentar parar de novo**. Ela encerra o que o Runner ainda reconhece da sessão, mesmo depois de ele ter sido reiniciado, e conclui como **Parada**. No Windows não há grupo de processos: “terminou” quer dizer que o servidor e o supervisor da sessão terminaram, e processos que eles abriram e sobreviveram não são rastreáveis.

As cópias de sessões paradas e os apps antigos o Runner apaga sozinho. Para recuperar mais espaço, como dependências e versões do Node, use **Liberar espaço** em **Ajustes** ([Ferramentas deste computador](../comecar/pre-requisitos.md)).

## Se der errado

### “Não foi possível instalar as dependências”

Selecione a sessão e procure a falha nos logs de **Build**.

### “Não há espaço suficiente para preparar a sessão.”

Apague sessões antigas ou use **Liberar espaço** em **Ajustes**, e tente de novo.

### “A sessão ainda está sendo parada.”

Aguarde alguns segundos e tente de novo.

### “A consulta de logs é inválida ou a sessão é antiga e não tem logs consultáveis.”

Confira os filtros ou escolha uma sessão recente.

### O aparelho está bloqueado

Desbloqueie a tela: a sessão espera e abre o app sozinha ([O que o Runner faz](../projetos/o-que-o-runner-faz.md)).

### “O compartilhamento só funciona para uma sessão web em andamento”

Inicie a sessão no navegador e tente de novo.

### “Não há endereço de rede local para compartilhar.”

Conecte o computador à Wi-Fi ou à rede e tente de novo.

### O link não abre no outro aparelho

Confira se os dois estão na mesma rede. Depois de mudar de rede, pare o compartilhamento e inicie outro.

### Os logs não mostram o que eu esperava

Clique em **Limpar filtros** e confira se o campo **Buscar nos logs** está vazio.

Veja também [Resolver problemas](../problemas/problemas.md).
