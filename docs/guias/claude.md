# Usar com o Claude

## Para que serve

**O que é:** a ponte que deixa o Claude Code operar o Mobile Runner: rodar sessões, ler logs e requisições, usar o aparelho e juntar provas.

**Quando usar:** quando você quer pedir em palavras o que faria com vários cliques, ou quando um bug precisa de evidências prontas para o ticket.

O Claude Code é um assistente que trabalha no seu computador. Você conversa com ele em português, do jeito que falaria com um colega, e ele usa o Runner por você. Não precisa decorar nenhum nome de ferramenta: os nomes que aparecem neste guia estão aí para você entender o que o agente faz, não para digitar.

Ele pode:

- conferir e instalar o que falta no computador;
- escolher projeto, versão, ambiente e aparelho, ligar o emulador e iniciar a sessão;
- instalar o app, usar a tela e ler console e rede com filtros;
- inspecionar o que o app guarda e como ele se comporta;
- capturar, gravar vídeo e juntar as provas para um ticket.

### Palavras deste guia

| Palavra | O que significa |
| --- | --- |
| **MCP** | Model Context Protocol: o jeito padrão de o Claude Code usar ferramentas de outros programas. |
| **Ferramenta** | Uma ação que o agente pede ao Runner, como `session_run` ou `device_act`. |
| **Sessão** | Uma execução do projeto no Runner ([Primeiros passos](primeiros-passos.md)). |
| **Requisição** | Um pedido do app a um servidor. O Runner registra todas. |
| **Evidência** | A pasta com resumo, logs, capturas e vídeos de uma sessão, pronta para o ticket. |
| **Live Reload** | O app do aparelho atualiza a cada arquivo salvo ([Live Reload e Branch](live-reload.md)). Vale quando você não diz uma branch. Com uma branch, o app do aparelho também carrega as telas pelo Runner, mas sem recarga. |

### Como a conexão funciona

O Runner traz um servidor MCP.

![Como o agente usa o Runner pelo MCP: o agente fala com o servidor MCP, que fala com o núcleo](img/runner-claude-mcp.svg)

- Ao clicar em **Conectar**, o Runner registra no Claude Code um servidor chamado `mobile-runner`, no escopo do seu usuário, ou seja, para todas as suas conversas.
- Quando o agente precisa, ele inicia esse servidor, e o servidor pede tudo ao Mobile Runner. O aplicativo continua sendo quem prepara, executa e guarda as sessões.

Se o Runner estiver fechado, o agente o abre sozinho em segundo plano, espera até 30 segundos e repete o pedido, sem você precisar fazer nada. Só se o aplicativo não estiver instalado, ou não abrir a tempo, o agente recebe uma mensagem dizendo o que fazer.

A conexão é feita uma vez por computador e acompanha cada atualização do Runner sozinha:

- o comando registrado no agente nunca muda, e ao abrir o Runner uma conexão antiga é refeita;
- o servidor também diz ao agente como transformar um pedido em sessão (achar o projeto, planejar, resolver pendências, iniciar, observar, provar), sem depender de outras ferramentas;
- as sessões que o agente inicia aparecem em **Sessões**, e você acompanha ou para qualquer uma, como se fossem suas.

### A tela Agentes

**Agentes** é a tela do menu lateral onde você liga o agente ao Runner. Abaixo do título, o texto diz “Ligue o Claude Code ao Mobile Runner para ele rodar, ver e mexer nos seus apps por você. Deixe o Runner aberto enquanto o agente trabalha.” A tela tem quatro passos (detalhados mais abaixo); os dois primeiros são estes.

**1. A linha Claude Code.** Mostra o estado da conexão e o botão que cabe a ele:

| Estado | Quer dizer | Botão |
| --- | --- | --- |
| **Não instalado** | O Claude Code não está neste computador. | O link **Ver como instalar** |
| **Não conectado** | O Claude Code existe, mas ainda não conhece o Runner. | **Conectar** (mostra **Conectando…** enquanto trabalha) |
| **Conectado** | O agente já usa o Runner. | **Desconectar** |
| **Desatualizado** | A conexão aponta para uma pasta de dados antiga. | **Atualizar conexão** (mostra **Atualizando…**) |
| **Não conferido** | O Claude Code demorou demais para responder; o Runner não sabe se está conectado e confere de novo sozinho. | Nenhum |

**Runner Copiloto (opcional).** Um plugin com sete habilidades que ensinam o agente a investigar, validar, depurar, corrigir e juntar evidências, sempre com prova. **Instalar** e **Remover** cuidam de tudo, e o Runner mantém a versão em dia sozinho. Depois de instalar, abra uma conversa nova no Claude Code. O que pedir e como cada habilidade responde está em [Habilidades do Copiloto](copiloto.md).

Enquanto a tela carrega, ela diz “Verificando o agente…”. Depois ela aparece inteira, de uma vez, com um resumo (**Tudo pronto para o agente**, **Falta 1 item** ou **Faltam N itens** citando o que falta e onde, ou **Acessos não conferidos** quando a leitura dos acessos falha, sem nunca dar a tela por pronta) e quatro passos fixos, nesta ordem. Nada some nem aparece conforme o estado: só o selo, o texto e a ação mudam no lugar. A tela confere sozinha a cada poucos segundos enquanto está visível e para quando a aba fica oculta.

**1. Conectar o Claude Code.** Estado (**Não instalado** com o link **Ver como instalar**, **Não conectado** com **Conectar**, **Desatualizado** com **Atualizar conexão**, **Conectado** com **Desconectar**). **Em uso** troca o selo enquanto uma chamada do agente estiver em andamento ou tiver terminado há menos de 10 segundos; conexão aberta e a conferência do Copiloto não contam. O Runner avisa a tela quando o uso começa e quando termina, sem consulta repetida. Se a ação falha, a mensagem aparece em linha abaixo do passo e o estado anterior continua visível.

**2. Runner Copiloto (opcional).** O agente Runner Copiloto e as 7 habilidades (operar, investigar, validar, depurar, corrigir, cumprir uma spec e montar as evidências) ficam sempre listados, com a frase de cada uma. Só o selo e o botão mudam: **Não instalado** com **Instalar**, **Instalado** com **Remover**, **Atualizando…**, ou **Indisponível** sem botão e a frase “Precisa do Claude Code instalado.”.

**3. Acessos no Mac e nos aparelhos.** Um grupo pelo computador e por celular conectado, com todos os itens que o Runner sabe conferir, sempre à vista: **Liberado**, **Falta liberar** (com **Como liberar** em passos e, quando o Runner faz sozinho, o botão **Liberar**) ou **Não conferido** (o que o aparelho ainda não informou). Sem aparelho conectado aparece o grupo “Nenhum celular conectado” com a orientação para ligar um por cabo ou abrir um aparelho virtual.

**4. Controle do aparelho pelo agente.** É o que deixa o agente ler a tela do aparelho, tocar, digitar, rolar e tirar print. Logs, rede e inspetor funcionam sem ele. O que é preciso depende de onde o app roda:

| Onde o app roda | Precisa do automatizador? | Como funciona |
| --- | --- | --- |
| **Navegador** | Não, e não há chave. | O agente usa a própria janela da sessão. |
| **Android** | Não. Nenhum app é instalado para isso. | O Runner controla pela depuração USB, sem aparecer na tela. O seu toque pela sessão funciona sempre; a chave só permite ou bloqueia o agente. |
<!--mac-->
| **iPhone e Simulador** | Sim. | O automatizador é um app que o Runner abre no aparelho e que aparece na tela enquanto está ligado. Desligado, nada do Runner roda no aparelho e a tela da sessão fica só para ver. |
<!--/mac-->

A chave **Ligar em todas** (padrão desligada) decide quando o controle liga:

- **Desligada:** liga sozinho na primeira vez que o agente olhar ou mexer na tela da sessão.
- **Ligada:** liga na hora nas sessões abertas e já nasce ligado nas próximas. Desligar de novo também vale na hora.
- **Numa sessão só:** use a chave **Controle pelo agente** dentro dela. O que você escolhe ali vale mais que a chave geral.
<!--mac-->

O automatizador do iPhone e do Simulador sai do aparelho sozinho cerca de 20 segundos depois que a última sessão que o usa termina; rodar de novo antes disso aproveita o que já está aberto. Desligar a chave tira na hora. Ele só continua enquanto outra sessão no mesmo aparelho precisar dele, ou enquanto o app de um iPhone de verdade falar com o computador por meio dele.
<!--/mac-->

<!--mac-->
No Mac, **Neste Mac** traz **Ferramentas de desenvolvedor** só com o Xcode instalado (botão **Liberar**: sem isso, o Mac pede sua senha toda vez que o Runner abre o controle do iPhone ou do Simulador). Com um iPhone de verdade conectado e sem equipe de assinatura Apple (o Runner a escolhe sozinho quando existe), traz também **Gravação de Tela** (Ajustes do Sistema › Privacidade e Segurança › Gravação do Áudio do Sistema e da Tela; sem equipe de assinatura, o Runner vê e toca no iPhone pelo Espelhamento do iPhone, que precisa desta permissão; o botão **Abrir ajuste** abre essa tela, e, se o Mobile Runner já aparece ligado de uma versão anterior, remova-o da lista e adicione de novo uma vez). Cada iPhone conectado traz **Confiar neste computador**, **Modo Desenvolvedor** (Ajustes › Privacidade e Segurança; falta só quando o iPhone diz que está desligado) e **Automação de Interface** (Ajustes › Desenvolvedor; falta só quando o iPhone pediu o código ao abrir o controle da tela, e antes disso fica **Não conferido**).
<!--/mac-->

Cada Android traz **Depuração USB** (em qualquer computador). Fora do Mac não há ajustes de computador: a tela mostra só os Androids conectados.

### O que o agente pode fazer, ferramenta por ferramenta

Cada ferramenta é uma ação que o agente pede ao Runner. Nas tabelas, a coluna do meio traz pedidos que você pode digitar, formais ou informais, e a última diz o que o agente faz e responde. O agente entende pedidos em português do dia a dia e escolhe a ferramenta sozinho.

#### Rodar e parar sessões

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `session_run` | "Roda a Loja no emulador e me mostra os erros de rede." Ou: "Sobe a Loja de homologação no meu celular, com o Pagamentos local." | Entende o pedido como a pessoa disse (campo `say`): projeto, "com X ligado" (o projeto ligado, pela pasta dele), plataforma, "físico", "branch Y". Acha o projeto e os ligados pelo nome, escolhe ambiente e aparelho (as palavras "físico" e "emulador" valem), instala o que falta, planeja, inicia e espera o app ficar pronto, por até 120 segundos (no máximo 240). Quando fica pronto e o controle do aparelho já está ligado, traz a primeira tela lida; se a porta ainda está sendo solta pela sessão anterior, espera uns segundos. Diz o que escolheu e por quê. Sem branch, roda a sua pasta com Live Reload. Se já há uma sessão igual em andamento, usa essa. Para e diz o que fazer quando precisa de você: um valor de variável, uma aprovação na janela do Runner, um aparelho para conectar ou desbloquear, ou uma escolha entre opções. |
| `session_plan` | "Vê o que falta para rodar a Loja em desenvolvimento no Android, sem iniciar." | Verifica e devolve só as pendências, cada uma com a ação possível, os passos que a sessão executa e o `planDigest`, o código da verificação que o início exige. |
| `session_start` | "Pode iniciar." (depois de um plano sem pendências) | Inicia com o `planDigest`. Aceita branch, tag ou SHA, aparelho, variante e `linkTo` (projetos ligados). Sem branch, roda a pasta do projeto como Live Reload; com branch, roda essa versão fixa, sem recarga, pelo mesmo caminho: o app do aparelho carrega as telas pelo Runner, que acompanha console, rede e tela. Para deixar o app no aparelho sem o Runner, use `app_install`. |
| `session_stop` | "Para a sessão da Loja." | Para a sessão e limpa a cópia de trabalho. O estado em **Sessões** passa por **Parando** e **Parada**. O emulador ou simulador que o Runner ligou para ela é desligado, se nenhuma outra sessão o usa. |
| `session_verify` | "A sessão da Loja ficou em Não parou. Confere se ela realmente acabou." | Confere agora se os processos da sessão já terminaram. Se terminaram, ela passa a **Parada** e pode ser excluída. Nada é encerrado. |
| `session_rerun` | "Roda de novo a última sessão, igualzinha." | Repete uma sessão que terminou, com as mesmas escolhas e uma verificação nova. Com uma sessão igual já em andamento, devolve ela. |
| `sessions_list` | "Que sessões estão rodando?" Ou: "Mostra também as que terminaram." | Lista as sessões em execução com estado, versão (branch e commit), porta, aparelho, plataforma, app compilado e o estado do Live Reload. De cada projeto ligado, diz se o app usa o código local ou o publicado. As que terminaram só entram quando você pede. |

#### Projetos, versões e o computador

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `runner_status` | "O Runner está aberto? Quantas sessões tenho ativas?" | Diz se o Runner está aberto, quantos projetos ele tem e quantas sessões ativas. |
| `projects_list` | "Quais projetos eu tenho cadastrados?" | Lista os projetos com ambientes (id e descrição), variantes e plataformas. |
| `project_options` | "Quais branches a Loja tem? Tem alteração minha sem commit?" Ou: "Acha o commit que começa com 3f9a1c2." | Mostra branches e tags (com a atual e se há alterações na pasta), ambientes, plataformas e variantes, o que o projeto exige e os projetos ligados que podem atendê-lo, com as sessões deles já rodando. Com o início de um SHA, localiza o commit. |
| `project_screens` | "Quais caminhos salvos a Loja tem?" Ou: "Fecha sozinho o aviso Novidades da versão." | Mostra os caminhos e avisos que o agente conhece do app, ensina um aviso, liga, desliga e apaga. Um aviso novo nasce desligado. |
| `code_find` | "Onde no código ficam os pedidos: a tela Meus pedidos, a rota /pedidos e a chamada /v1/pedidos?" | Procura tudo de uma vez no código que a sessão está rodando, nos projetos ligados a ela e depois nos outros cadastrados. Mostra até 3 lugares por item, com arquivo, linha e motivo (define a rota, faz a chamada, texto da tela). Se você pedir o caminho, segue da tela até a chamada e, quando o código do servidor está nesta máquina, até a linha que responde; quando não está, diz isso e pergunta a pasta. Só lê. |
| `prerequisites_check` | "O que falta no meu computador para rodar no Android?" | Confere Git, Java, Android SDK e emulador, disco e rede (e, no Mac, as ferramentas de iOS) e devolve só o que falta ou pede atenção, com a causa e a ação. |
| `prerequisite_install` | "Instala o Java e o Android SDK pra mim." | Instala ou conserta Node (a versão do plano), Java, Android SDK, emulador Android e Git (e, no Mac, as ferramentas de iOS). Espera até 4 minutos. Para o Android SDK e o emulador, o Runner pergunta a você, na janela, “Aceitar as licenças do Android SDK?”; só com o seu **Permitir** a instalação segue. O agente nunca aceita os termos sozinho. |

#### Aparelhos

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `devices_list` | "Que aparelhos Android eu tenho aí?" | Lista conectados, emuladores que dá para ligar e emuladores sem imagem instalada, e diz se a tela aparece sem sessão. Um celular sem autorização aparece como não autorizado, e você libera no aparelho. |
| `devices_boot` | "Liga o emulador, mas ainda não abre sessão." | Liga o emulador e espera ficar pronto, sem abrir sessão. O aparelho ligado aqui fica ligado até a pessoa desligá-lo: uma sessão só desliga o que ela mesma ligou. |
| `devices_create` | "Cria um emulador Pixel 8 com Android 15." | Cria o aparelho com o modelo e o sistema que `devices_list` com `models: true` oferece (com o tamanho de tela, quando a ferramenta informa), e devolve o id dele. Ele aparece na lista com `created: true` e já serve numa sessão. Sem Android instalado, a resposta diz o que instalar. |
| `devices_delete` | "Apaga o emulador que você criou." | Apaga um aparelho virtual que o Runner criou, desligado; nunca os seus. |
| `device_open_outside` | "Abre o Simulador numa janela." | Abre o aparelho virtual da sessão numa janela própria, e a imagem no Runner continua. O emulador Android reinicia com janela e o app é instalado de novo, então só com `restart: true`, depois de você concordar. |
| `device_close_outside` | "Fecha a janela do emulador." | Traz o aparelho de volta para dentro do Runner. O Simulador fecha a própria janela e o aparelho continua ligado, com a sessão e os logs; o emulador Android reinicia sem janela e o app abre de novo, então só com `restart: true`, depois de você concordar. `device_capabilities` mostra em `window` se o aparelho está fora do Runner agora. |
| `device_restart` | "Liga o aparelho de novo." | Depois de o emulador ou o Simulador desligar (por exemplo, você fechou a janela do emulador pelo X), liga o aparelho de novo sem janela e abre o app da sessão. |
| `device_start_over` | "Apaga o app e instala do zero." | Em qualquer aparelho, com o seu sim na janela do Runner: o app sai do aparelho com os dados dele, o app desta sessão é instalado de novo e abre. Um app de loja ou de versão final só sai com o seu sim. |
| `device_view` | "Me mostra a tela do celular conectado." | Captura a tela de um aparelho sem sessão (Android conectado ou emulador ligado). Onde não dá, diz o motivo. |
| `phone_mirror` | "Espelha os dois celulares." "Grava os celulares espelhados." | Na página **Espelhamento**, lista os celulares de verdade, coloca até dois lado a lado, tira, captura uma imagem ou grava um vídeo só com todos, sem projeto nem sessão. Só mostra: para tocar no app, use uma sessão. |

#### Usar o app: ver, tocar, esperar e mudar o aparelho

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `device_capabilities` | "O que você consegue fazer nesse aparelho?" Ou: "Tenta o controle de novo." | Diz, por operação, o que está disponível, limitado ou indisponível, com o motivo, e o estado do controle (preparando, pronto, falhou, bloqueado, não encontrado, ocupado). Com o controle pronto, mostra a bateria do celular; abaixo de 30% e fora do carregador, o Runner também avisa uma vez nos Logs. Com nova tentativa, recomeça o controle. |
| `device_observe` | "O que está aparecendo na tela agora?" | Lê a tela como uma lista de elementos, cada um com uma referência como `e12`, papel, nome e posição. Pode anexar a captura. A lista vem enxuta, com até 300 elementos e as listas longas resumidas, e o cabeçalho diz o que ficou de fora. |
| `device_act` | "Entra no login com o e-mail ana@exemplo.com.br e a senha que eu te passei, e toca em Entrar." | Toca, segura, digita, limpa, rola, desliza, arrasta, aperta teclas (como Enter ou voltar) e abre endereços. Pelo nome, escolhe primeiro o que dá para tocar e o que está no diálogo aberto; se dois tiverem o mesmo nome, pergunta qual, dizendo onde cada um está. Se uma notificação estiver sobre o ponto do toque, primeiro a recolhe para a central de notificações, sem abri-la. Cada ação vira uma linha em **Agentes** nos logs. O texto digitado nunca entra nessa linha. A resposta já diz o que entrou e saiu da tela. |
| `device_flow` | "Digita ana@exemplo.com.br no campo E-mail, toca em Entrar e espera aparecer Início." | Faz vários passos de uma vez, em ordem, até 20. Para no primeiro que não der certo e conta qual foi, por quê, quanto cada um demorou e como a tela ficou. É mais rápido do que pedir um passo por vez. "Salva este caminho como Meus favoritos" guarda os passos, e "Vai para Meus favoritos" repete ([Telas conhecidas](telas-conhecidas.md)). |
| `device_wait` | "Espera aparecer a palavra Pedido confirmado." | Espera um texto aparecer ou sumir, um elemento voltar, a página chegar a um endereço ou a tela ficar parada. Aceita alternativas, como a tela seguinte ou a mensagem de erro, e diz qual veio. Sem resultado no prazo (padrão 10 segundos, no máximo 60), diz que estourou o tempo, o que está na tela no lugar e o nome mais parecido com o que você pediu. Só diz que algo sumiu depois de ler a tela do app por inteiro: com outro app ou uma notificação na frente, avisa que não dá para saber. |
| `device_app` | "Fecha o app e abre de novo." Ou: "Limpa os dados do app." | Abre, fecha, reabre, instala um `.apk`, desinstala, limpa dados, vê se está rodando e lista apps. Desinstalar e limpar dados apagam coisas: o Runner abre um diálogo com o app e o aparelho e só segue depois do seu **Permitir**. |
| `device_environment` | "Deixa o app sem internet e vê se a tela de erro aparece." Ou: "Fonte grande." "Gira a tela." "Estou em São Paulo." "Dá permissão de câmera." "Manda uma notificação." | Muda rede, localização, permissões, tamanho da fonte, giro, notificação e biometria, e na web o tamanho da página. Entende pedidos soltos e, se não entender, lista o que dá para pedir. Vários pedidos numa frase rodam em ordem. |

#### Logs, rede e resumo

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `session_summary` | "A sessão deu certo? Me resume." | Resume estado e etapa, de onde vem o código (branch, commit, arquivos alterados na pasta e, de cada projeto ligado, se é local ou publicado), se o app está pronto, contagens por origem e nível, quantas vezes o app carregou uma página, os últimos erros do console e as requisições com erro. Com período, compara antes e depois. |
| `session_logs` | "Mostra o que deu erro." "As chamadas que falharam." "O log nativo." "Só as chamadas para api. com status a partir de 400." | Lê os logs com filtros por origem, gravidade, texto, período, método, servidor, faixa de status e falha. Continua de onde parou. Com detalhe, os objetos do console vêm inteiros. |
| `session_request` | "Abre a chamada que deu 500 por inteiro." | Mostra uma requisição completa: endereço com parâmetros, status, duração, cabeçalhos e corpos, sem máscara. Corpo binário vem só com tipo, tamanho e caminho do arquivo. Traz também quem fez a chamada, no código do app quando há source map. |
| `session_screenshot` | "Mostra a última captura da sessão." | Devolve a última captura de tela da sessão; sem nenhuma guardada, mostra a tela agora, sem salvar arquivo nem ligar o controle. |

#### Inspetor do app

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `inspector_dom` | "Qual é a cor e o tamanho de fonte do botão com id pagar?" | Lê os elementos de um seletor CSS (tag, classes, texto, posição e tamanho) e o valor calculado das propriedades que você citar; com `component`, o componente de cada elemento quando o framework informa. |
| `inspector_storage` | "Mostra o localStorage." "O que tem no banco do app?" "Quais são os cookies?" | Lê localStorage, sessionStorage, cookies, IndexedDB e SQLite; no localStorage e no sessionStorage também grava e apaga uma chave ("põe tema=escuro no localStorage"). Os bancos são só de leitura, sobre uma cópia. Em bancos, lista, mostra as tabelas e lê até 500 linhas por página. |
| `inspector_sources` | "Põe um breakpoint na linha 40 do app.js." "Continua." "Roda isso no app: document.title." | Usa o depurador do DevTools: lista scripts, lê um arquivo, põe e tira breakpoint, pausa, continua, anda passo a passo e roda uma expressão na página. Pausas devolvem a pilha de chamadas. |
| `inspector_performance` | "O app está vazando memória? Mede antes e depois de abrir o carrinho." | Mede memória, nós do DOM, listeners, tempo em scripts e layout, carregamento, primeira pintura, recursos e quadros por segundo; o que o aparelho não informa vem vazio. Pode coletar o lixo antes, para a memória medida ser a que a página realmente guarda. |
| `inspector_store` | "Quais ações do NgRx rodaram? O que a última mudou?" | Lista as ações do store (NgRx ou Redux) e, para uma ação, o estado depois dela e o que ela mudou. |

#### Provas e evidências

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `session_capture` | "Tira um print da tela agora." | Salva uma captura do aparelho na pasta de dados do Runner e mostra a imagem e o caminho. |
| `session_record_start` e `session_record_stop` | "Grava a tela enquanto eu repito o erro." "Pode parar a gravação." | Começam e param o vídeo da tela, também no navegador (uma gravação por sessão). A gravação pede 5 GB livres. O agente devolve o caminho do vídeo e o do passo a passo: um arquivo com cada toque, o minuto, as chamadas e os erros, pronto para colar no ticket. |
| `session_artifact` | "Onde está o app que você compilou?" | Devolve caminho, tipo, id do app, tamanho e sha256 do app da sessão. O caminho serve para instalar a mesma versão em outro aparelho. |
| `session_evidence` | "Junta tudo para o ticket com o título Pagamento não confirma." | Monta a pasta de evidências e devolve o caminho, o texto do ticket pronto para colar, o que anexar e o que não deve sair do time. Aceita título e notas livres, como os passos para reproduzir. |

#### Instalar sem abrir sessão

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `app_install` | "Instala a tag v1.4.0 da Loja no meu celular." Ou: "Instala o arquivo /Users/ana/Downloads/loja-hml.apk no emulador." | Começa a instalação, devolve na hora o id dela e confere plataforma, processador e versão do sistema antes. O app fica completo e funciona sem o Runner. Um arquivo só é instalado depois do seu sim na janela. |
| `app_install_status` | "Como está a instalação?" "Cancela essa instalação." | Mostra a etapa de uma instalação ou de todas. Cancela a que ainda não chegou ao aparelho. Concluído com aviso quer dizer que o app foi instalado, mas não ficou aberto. |

#### Controle pelo agente

Cada sessão com aparelho tem a chave **Controle pelo agente**, que mostra o estado real: **Automático** (liga sozinho quando o agente olhar ou mexer na tela), **Preparando…**, **Ligado**, **Desligado** (você a desligou nesta sessão) ou **Indisponível** (o motivo vem no texto abaixo da chave). O ⓘ ao lado explica o estado e como o controle funciona naquele aparelho. No fim da mesma linha, **Agente nesta sessão** diz **Agindo** ou **Parado**, na hora em que muda. No Android, desligado, o agente não age nesta sessão; seu toque continua funcionando sempre. A sessão nasce com o controle desligado e a primeira vez que o agente usar `device_observe`, `device_act` ou `device_wait` a chave liga sozinha, a menos que você tenha desligado a chave daquela sessão; então o agente recebe uma linha dizendo que o controle está desligado e pedindo para você ligá-la. O print guardado da sessão (`session_screenshot`) segue disponível sem o controle. A chave geral, **Ligar em todas**, fica na aba **Agentes**; a da sessão vale só para aquela sessão.
<!--mac-->

No iPhone e no Simulador, ligado, o agente pode agir e você pode tocar por aqui; desligado, nada do Runner roda no aparelho e o agente não age. O Simulador desligado mostra a tela só para ver, e tocar nela avisa “No iPhone, o toque por aqui usa o controle do aparelho: ligue Controle pelo agente nesta sessão — ou use a janela do Simulador.” O iPhone de verdade desligado não espelha: o painel diz “Controle desligado: use o app no próprio iPhone. Ligue Controle pelo agente para ver e tocar por aqui.” No iPhone de verdade, o print pedido pelo agente é uma ação dele: liga o controle e usa a imagem do controle; com a chave da sessão desligada por você, a resposta é a mensagem de controle desligado. O botão **Capturar a tela** no iPhone de verdade com a chave desligada não liga o controle: diz “Ligue Controle pelo agente para capturar a tela do iPhone por aqui.” No iPhone de verdade com a chave ligada e equipe de assinatura, a tela espera o controle abrir (na primeira vez neste Mac pode levar alguns minutos) e passa ao dele; o Espelhamento só entra sem equipe de assinatura. No Simulador a captura funciona sem o controle. Com a chave de todas desligada, no iPhone e no Simulador nada do Runner roda no aparelho até o controle ligar.
<!--/mac-->

<!--mac-->
No Mac, o agente controla também o Simulator do iPhone e o iPhone de verdade.

**Simulador**

- Capturar e gravar funcionam, e `device_observe`, `device_act`, `device_app` e `device_environment` controlam o Simulador.
- A árvore nativa vem do WebDriverAgent, e a página da WebView entra dentro do elemento `webview`, como no Android.
- Texto com acento, ideograma e emoji entram inteiros pelo teclado. Um gesto num elemento da página é o toque nativo no lugar dele.
- Em paisagem, as posições seguem a tela girada, não a captura do Simulador, que vem sem girar.
- `device_app` instala um `.app` e não limpa dados (o Simulador não tem comando para isso). `device_environment` também muda o tamanho do texto e a barra de status.
- Localização, permissões, tamanho do texto, barra de status, notificação, endereço e ciclo do app usam o `simctl`. Rede, tamanho da tela e biometria dizem que o Simulador não tem comando para isso.
- Botão voltar, apps recentes e volume não existem no Simulador (o agente só aperta início).
- O Runner compila uma vez, sem assinatura, o agente WebDriverAgent (fixado em um pacote npm conferido por SHA-512), guarda-o na pasta de dados do Runner, nunca no checkout do app, abre-o só em loopback com a sessão e o fecha cerca de 20 segundos depois que a última sessão naquele aparelho termina.
- Na primeira vez a compilação leva alguns minutos e `device_capabilities` mostra o estado `preparing`; se passar de 1 minuto, vira `failed` com o motivo e `retry` tenta de novo. Sem Xcode ou com falha de compilação, a sessão roda e as ferramentas dizem o motivo.

**iPhone de verdade**

- O Runner assina o mesmo agente com o time de desenvolvedor das contas do seu Xcode (lido dos certificados do chaveiro; nenhuma senha é pedida nem guardada), instala-o no aparelho e o fecha ao parar.
- Ele alcança o agente pelo cabo USB (usbmuxd) quando o aparelho está ligado e, sem cabo, pela rede Wi-Fi do Mac, pelo nome que o iPhone anuncia (`<nome>.local`), na porta 8100. Só quando nenhum dos dois acha o aparelho a sessão pede o cabo ou o mesmo Wi-Fi.
- O modo `wda` de `device_capabilities` tem observar, tocar, digitar, rolar, volume, captura e a mesma fusão da WebView.
- O aparelho precisa estar desbloqueado, com o Modo de Desenvolvimento ligado e com a confiança no seu perfil de desenvolvedor (Ajustes > Geral > VPN e Gerenciamento de Dispositivo). Cada falta vira uma mensagem com o que fazer no iPhone.
- `device_app` abre, fecha, instala `.ipa` ou `.app`, desinstala (com aprovação), lista e vê o estado. Localização, permissões, rede, tema, notificação e barra de status dizem que o iPhone não tem comando para isso.

Sem equipe de assinatura

- Sem conta no Xcode, ou com a assinatura recusada, a sessão passa ao modo `mirroring`.
- O Runner lê a janela do app iPhone Mirroring do macOS por OCR (só caixas de texto, sem papéis nem árvore do app) e age com mouse e teclado públicos do macOS.
- A janela precisa estar aberta e visível, o iPhone desbloqueado, e o Mobile Runner precisa das permissões Gravação de Tela e Acessibilidade.
- Nesse modo cada operação sai como limitada com o motivo, acento e símbolo não têm garantia, a página da WebView não entra na árvore, e voltar, volume, endereço e girar a tela não existem. `device_capabilities` mostra o modo e por que o agente não foi usado.
<!--/mac-->

A pasta de evidências fica em `evidence`, dentro da pasta de dados do Runner. Ela guarda `ticket.md` (o texto pronto para colar), `resumo.md` (projeto, branch, commit, ambiente, plataforma, aparelho, horários, as notas que você pedir e os erros) e `logs.md` (resumo, erros, rede em tabela com link para o detalhe, console, ações do agente e arquivos; o mesmo formato do **Salvar logs**), as capturas, os vídeos com o passo a passo de cada um e as requisições da sessão.

No Android, `device_observe` e `device_act` bastam para ver, tocar e digitar. Texto com acento só entra em campo da página (WebView); um campo nativo recusa o acento com o motivo.

#### Pedir de qualquer jeito, liberar espaço e manter o Runner

| Ferramenta | Você pede | O que o agente faz |
| --- | --- | --- |
| `runner_ask` | "Quanto espaço o Runner ocupa?", "Limpa o espaço dos apps antigos.", "Para a sessão da Loja.", "Toca em Entrar.", "A porta 4200 está ocupada, libera.", "Atualiza o Runner." | A entrada única: recebe só o pedido, nas suas palavras (`say`), escolhe a ferramenta certa e executa, dizendo o que entendeu. Se faltar algo ou o pedido couber em duas ferramentas, responde com a pergunta e as opções reais (sessões, projetos, aparelhos, categorias de limpeza) e a resposta seguinte só completa. |
| `cache_estimate` | "Quanto espaço o Runner ocupa?" | Mostra o que o Runner ocupa por categoria (dependências, Node, Android, registros, cópias do Live Reload e apps antigos) e quanto dá para liberar agora. |
| `cache_prune` | "Libera o espaço dos apps antigos e das dependências." | Apaga as categorias pedidas, as mesmas de **Ajustes**, **Liberar espaço**. Sem dizer quais, pergunta com a lista. Pede o seu **Permitir** na janela antes. Sessões em andamento e cópias com alterações suas ficam. |
| `session_remove` | "Apaga a sessão parada." | Tira da lista sessões que já pararam, com logs, capturas e gravações. Nunca uma em execução. Pede o seu **Permitir**. |
| `port_free` | "A porta 4200 está ocupada, libera." | Encerra o programa que ocupa a porta, dizendo o nome dele na janela. Se a porta é de uma sessão do Runner, diz qual para parar; a do próprio Runner, do adb e dos emuladores ele recusa. Pede o seu **Permitir**. |
| `project_add` | "Cadastra o projeto da pasta ~/projetos/loja." | Cadastra a pasta, que só é lida. |
| `project_remove` | "Tira o Pagamentos do Runner." | Tira o projeto da lista; a pasta não é apagada. Pede o seu **Permitir**. |
| `contract_read` | "Mostra a configuração da Loja." | Lê o `.mobile-runner.json`, o que ele oferece e um rascunho quando o projeto ainda não tem arquivo. |
| `contract_save` | "Salva essa configuração na Loja." | Grava o `.mobile-runner.json`, validado como a tela valida, só na branch da pasta. Pede o seu **Permitir**. |
| `project_variables` | "Quais variáveis faltam na Loja em homologação?" | Diz quais variáveis o projeto pede e quais faltam, só os nomes. Quem preenche é você, na aba **Variáveis**. |
| `runner_update` | "Atualiza o Runner." | Confere, prepara e espera a versão nova ficar pronta, e troca só com o seu **Permitir** e sem sessão em andamento. O Runner reabre sozinho. |
| `session_share` | "Compartilha a sessão da Loja na rede." | Abre a sessão web para outros aparelhos da sua rede por um link que expira, só com o seu **Permitir**; fecha quando pedir. |

### O que você vê quando o agente age

- Em **Logs**, o botão **Agentes** deixa só o que o agente fez: cada ação que muda algo, em português, como `Tocou em "Entrar"`. A linha marca **falhou** quando não deu certo, e, ao abrir, mostra **Deu certo** ou **Não deu certo** com a duração. Toque e digitação seus na tela do aparelho não entram. O texto que o agente digita nunca aparece nessa linha.
- Na imagem do aparelho, o ponto ou o elemento que o agente tocou ganha um contorno por cerca de 1 segundo.
- Para desinstalar, limpar dados, restaurar permissões, aceitar as licenças do Android SDK, liberar espaço, excluir sessões, encerrar o programa de uma porta, tirar um projeto, salvar a configuração, atualizar o Runner ou compartilhar uma sessão, o Runner abre um diálogo com o que será feito e onde, e os botões **Permitir** e **Cancelar**. Nada roda antes do seu **Permitir**, e o agente não tem como responder ao diálogo por conta própria: se você cancela, ele não apaga, instala nem muda nada.
<!--mac-->
- No iPhone, uma linha sob a barra da sessão diz quando o controle está sendo preparado (na primeira vez leva alguns minutos), quando está limitado, quando usa o iPhone Mirroring (só toca e lê o texto da tela) e, no iPhone de verdade, que o agente aceita comandos de quem estiver na mesma rede Wi-Fi, sem senha, enquanto o controle está ativo. Sem nada a avisar, a linha não aparece. Com mais de uma equipe de assinatura no Mac, **Ajustes** deixa escolher a que o Runner usa para o iPhone.
- O agente de controle do iPhone para quando a sessão acaba, falha ou o Runner fecha. No aparelho ele aceita comandos de quem alcançar a porta dele, por isso o Runner avisa sempre enquanto o controle do iPhone de verdade está ativo, com cabo ou sem.
<!--/mac-->

### O que o agente não faz

- Decidir o que é seu. Informar valores de variáveis, token e certificado, mudar os **Ajustes** (registro npm, certificado, hosts permitidos) e conectar ou liberar o próprio Claude ficam só com você, em telas do Runner. O que apaga ou muda a máquina (liberar espaço, excluir sessões, encerrar o programa de uma porta, tirar um projeto, salvar a configuração, atualizar o Runner, compartilhar uma sessão) o agente pede e você libera no diálogo. Quando um passo do agente para num deles, a ferramenta diz qual.
- Ler seus segredos. Nenhuma ferramenta entrega os valores das variáveis nem o token do registro npm. Os logs do Runner e do build saem com segredos mascarados.
- Esconder os dados do app em teste. O console do app e as requisições dele vêm completos, sem máscara, e podem conter tokens, cookies e até a senha que o app enviou num login. O mesmo vale para `logs.md` e para as requisições dentro da pasta de evidências. Revise antes de compartilhar.
- Digitar em telas do sistema, como a senha do próprio aparelho. Essa o agente pede para você digitar.
- Pular a verificação. Para iniciar, o agente chama antes `session_plan`. Sem o `planDigest` atual, o início é recusado.
- Alterar o projeto. O agente roda e observa. Ele não edita a pasta do projeto, não troca endereços (localhost, IP) nem mexe no `.mobile-runner.json` pelo Runner.

## Antes de começar

- O Claude Code instalado no computador. Se não estiver, a página **Agentes** mostra **Não instalado** e o link **Ver como instalar**.
- O Mobile Runner instalado pelo `scripts/install.sh`. Ele não precisa estar aberto: o agente o abre quando precisar, mas é bom deixá-lo aberto enquanto o agente trabalha.
- Projetos cadastrados e variáveis preenchidas ([Cadastrar projeto](cadastrar-projeto.md) e [Escolher ambiente](ambientes.md)). O agente usa o que já está configurado.
- Para aparelho de verdade, a depuração USB ligada e autorizada ([Executar no Android](android.md)).

## Passos

### Conectar o agente

1. Abra **Agentes** no menu lateral. Resultado esperado: a linha **Claude Code** mostra um destes estados: **Não instalado**, **Não conectado**, **Conectado**, **Desatualizado** ou **Não conferido**.
2. Clique em **Conectar**. Resultado esperado: o botão mostra **Conectando…**, o estado vira **Conectado** e o botão passa a ser **Desconectar**.
3. Abra uma conversa nova no Claude Code e peça "liste os projetos do Mobile Runner". Resultado esperado: o agente mostra os projetos cadastrados, com ambientes e plataformas.

### Receitas prontas

Cada receita é um pedido para copiar e colar numa conversa com o agente. Troque os nomes (Loja, Pagamentos, a tela, o e-mail) pelos seus. Use o botão **Copiar** do bloco.

#### Reproduzir um bug e juntar as evidências para o ticket

1. Cole o pedido abaixo. Resultado esperado: o agente roda o app, repete os passos, grava a tela, reúne logs e requisições e devolve o caminho da pasta de evidências, com `resumo.md`, `logs.md`, capturas e vídeo.

```text
Roda a Loja em homologação no emulador Android. Grava a tela, abre o carrinho, toca em Pagar e espera aparecer "Pedido confirmado". Se não aparecer, tira um print, abre a chamada que falhou por inteiro e junta as evidências com o título "Pagamento não confirma" e estas notas: carrinho com 2 itens, cartão de teste, toque em Pagar.
```

2. Cole no ticket o texto que o agente devolveu e anexe `resumo.md`, `capturas` e `videos`. Resultado esperado: quem recebe o ticket vê o vídeo, o print e o erro sem refazer nada. Não anexe `logs.md` nem `requisicoes`: neles o console e a rede vêm completos, sem máscara.

#### Comparar antes e depois de uma mudança

1. Peça a primeira medida e, depois de editar o código, a segunda. Resultado esperado: o agente resume os dois momentos lado a lado e diz o que mudou. Com Live Reload, o app recarrega ao salvar.

```text
Roda a Loja em desenvolvimento no navegador, abre a tela de produtos e me dá um resumo da sessão: erros, chamadas com falha e quantas vezes a página carregou. Guarda o último id do log. Eu vou editar o código e aviso.
```

```text
Salvei a alteração. Espera a tela recarregar e faz o resumo só do que veio depois do id que você guardou. Compara com o anterior: sumiram erros? apareceu alguma chamada nova?
```

#### Conferir as chamadas de analytics e de rede

1. Peça as chamadas filtradas por servidor. Resultado esperado: o agente lista método, status, duração e tamanho de cada chamada e abre por inteiro a que você pedir, com cabeçalhos e corpos.

```text
Na sessão da Loja no navegador, navega até a tela de produtos, abre o primeiro item e depois me mostra todas as chamadas para o servidor de analytics. Confere se o evento de visualização foi enviado uma vez só e abre o corpo dele.
```

```text
Mostra só as chamadas com status 400 ou maior, de qualquer servidor, e abre a primeira por inteiro.
```

#### Testar um login

O agente digita as credenciais que você passar na conversa e não as guarda. O texto digitado não entra nem na linha de atividade dos logs. Mas o app envia a senha ao servidor, e a requisição de login aparece completa na aba **Rede**: não anexe os logs a um ticket sem revisar.

1. Cole o pedido com uma conta de teste. Resultado esperado: o agente preenche e envia o login, espera a tela seguinte e diz se entrou.

```text
Abre a Loja em homologação no navegador e faz login com o e-mail teste.ana@exemplo.com.br e a senha que vou te passar agora: Teste@1234. Espera aparecer "Olá, Ana". Se não aparecer, me diz o erro que o app mostrou e o status da chamada de login.
```

2. Use uma conta só para teste. Resultado esperado: nenhuma senha de produção passa pela conversa. Se a tela pedir a senha do próprio aparelho, o agente para e pede que você digite.

#### Rodar no celular, no emulador ou no simulador

A palavra que você usa decide o aparelho:

| Você diz | O agente usa |
| --- | --- |
| "no celular físico", "no meu celular" | O Android conectado por cabo. Se houver mais de um, ele pergunta qual. |
| "no emulador" | O emulador Android; liga o primeiro disponível se nenhum estiver ligado. |
| Nada | O Runner escolhe: o primeiro aparelho já ligado, ou liga um emulador. |
<!--mac-->
| "no simulador" | O Simulador do iPhone. |
| "no iPhone" | O iPhone conectado, só quando você pede por ele. |
<!--/mac-->

1. Cole o pedido que combina com o que você quer. Resultado esperado: o agente diz qual aparelho escolheu e por quê, e a sessão aparece em **Sessões**.

```text
Roda a Loja em desenvolvimento no meu celular físico. O Pagamentos também tem que rodar do meu código.
```

```text
Roda a branch develop da Loja no emulador Android e me avisa quando a tela inicial carregar.
```

<!--mac-->
```text
Roda a Loja em desenvolvimento no simulador do iPhone e me mostra os erros de console.
```
<!--/mac-->

#### Instalar uma versão sem abrir sessão

1. Peça a instalação de uma branch ou tag. Resultado esperado: o agente começa a instalação, acompanha a etapa e diz quando o app foi instalado. O app fica no aparelho e funciona sem o Runner.

```text
Instala a tag v1.4.0 da Loja em homologação no celular do meu colega, sem abrir sessão. Me avisa quando terminar.
```

2. Para um arquivo que você já tem, passe o caminho. Resultado esperado: o Runner pergunta a você na janela; depois do seu sim, o agente instala.

```text
Instala o arquivo /Users/ana/Downloads/loja-hml.apk no emulador.
```

### Rodar e investigar, passo a passo

1. Peça: "Rode a Loja em desenvolvimento no Android". Resultado esperado: o agente lista os aparelhos, planeja e relata as pendências, se houver. Sem pendências, inicia a sessão, que aparece em **Sessões**.
2. Peça: "A sessão deu certo? Resuma". Resultado esperado: o agente responde com o estado, a etapa, os erros do console e as requisições com falha.
3. Peça: "Abra a requisição que deu 500 por inteiro". Resultado esperado: o agente mostra cabeçalhos e corpos.
4. Peça: "Grave a tela, reproduza o toque em Confirmar, pare e junte as evidências com o título 'Pagamento não confirma'". Resultado esperado: o agente devolve o caminho da pasta pronta para o ticket.
5. Peça: "Pare a sessão". Resultado esperado: o estado em **Sessões** muda para **Parando** e depois **Parada**.

### Do zero até a prova, em uma frase

Peça o ciclo inteiro: "Prepare o que faltar, rode a branch `develop` da Loja em desenvolvimento no emulador Android, ache por que a tela de pagamento falha e junte as evidências." O agente segue esta sequência:

- confere o computador e instala o que o Runner instala (Java, Android SDK, emulador);
- olha branches, ambientes e plataformas, e deixa o emulador pronto;
- planeja; se sobrar pendência com instalação, resolve e planeja de novo; sem pendência, inicia;
- percorre a tela, lê console e rede, abre a chamada que falhou e, depois de você editar o código, compara o antes e o depois;
- captura, grava, monta a pasta de evidências e para a sessão ao terminar.

Cada mudança que o agente faz na sessão (toque, captura, gravação, evidência, parada) deixa uma linha em **Agentes** nos logs.

### Acompanhar e manter a conexão

1. Com o agente trabalhando, olhe a página **Agentes**. Resultado esperado: aparece **Em uso**.
2. Se você mudar a pasta de dados, o estado vira **Desatualizado**. Clique em **Atualizar conexão**. Resultado esperado: o botão mostra **Atualizando…** e o estado volta a **Conectado**.
3. Para remover a ponte, clique em **Desconectar**. Resultado esperado: o estado passa a **Não conectado**, e as sessões já abertas continuam.

### Liberar o controle uma vez

1. Em **Neste Mac**, use o botão ou o link de cada item. Resultado esperado: o item some da lista ou mostra o passo que falta no sistema.
2. No grupo de cada Android, siga os passos de **Depuração USB**. Resultado esperado: cada Android conectado aparece com o nome dele; o aparelho mostra **✓ Pronto para o agente** quando autoriza este computador, ou diz o passo que falta (por exemplo, tocar em **Permitir** no aparelho).

<!--mac-->
No Mac, **Liberar** em **Ferramentas de desenvolvedor** abre a janela de senha do próprio macOS. Depois, o item some da lista e o Mac deixa de pedir sua senha cada vez que o agente abre o controle do iPhone ou do Simulador.
<!--/mac-->

### Exemplo real

Você abre **Agentes**, vê **Não conectado** e clica em **Conectar**. O estado vira **Conectado**. No Claude Code, você escreve: "roda a Loja no emulador e me mostra os erros de rede".

- O agente responde que escolheu o emulador `mobile-runner-34`, planejou sem pendências e iniciou a sessão.
- Em **Sessões**, a sessão aparece com o estado **Em execução**, e na página **Agentes** aparece **Em uso**.
- O agente lê as chamadas com status a partir de 400 e responde: "3 chamadas falharam: `POST /api/pedidos` com 500, duas vezes, e `GET /api/frete` com 404".

## Se der errado

### O estado ficou **Desatualizado**

Clique em **Atualizar conexão**.

### “Não foi possível conectar o Claude Code. Atualize-o e tente de novo.”

Atualize o Claude Code e clique em **Conectar** de novo.

### “O Claude Code não está instalado neste computador. Instale-o e abra esta página de novo.”

Use **Ver como instalar**, conclua a instalação e abra a página **Agentes** outra vez.

### “Não foi possível remover a conexão do Claude Code. Tente de novo.”

Clique em **Desconectar** de novo.

### O agente diz que não achou o Runner

- “O Mobile Runner não está instalado neste computador, então não foi possível abri-lo sozinho.” Instale o Runner com `scripts/install.sh` ([Instalar e atualizar](instalar-e-atualizar.md)) e peça de novo.
- “O Mobile Runner não abriu a tempo.” Abra o Mobile Runner à mão, espere a janela aparecer e peça de novo.
- “O Mobile Runner não respondeu.” Abra o Mobile Runner e peça de novo.

### O agente pede uma sessão que não existe mais

Peça a ele que liste as sessões de novo: ele precisa do identificador atual da sessão.

### O agente para e pede algo

É o comportamento certo: ele parou porque o passo é seu. Exemplos: preencher uma variável em **Projetos**, aprovar um diálogo do Runner, desbloquear o aparelho, conectar o cabo ou escolher entre dois aparelhos. Faça o que ele disse e peça "continua".

### O agente diz que o elemento não está mais na tela

A tela mudou entre a leitura e o toque. Peça "lê a tela de novo e tenta outra vez".

### O agente não consegue gravar nem capturar

A sessão precisa estar em execução, no navegador ou no Android. A gravação também pede 5 GB livres em disco: libere espaço em **Ajustes**, em **Liberar espaço** ([Ferramentas deste computador](pre-requisitos.md)).
<!--mac-->
No Mac, o Simulator do iPhone também grava e captura.
<!--/mac-->

### Relacionados

- [Executar no Android](android.md) e [Acompanhar o aparelho ao vivo](ver-aparelho-no-runner.md): o que o agente vê e controla.
- [Instalar o app no aparelho](instalar-no-aparelho.md): a instalação sem sessão que o agente também faz.
- [Gerenciar sessões](sessoes-e-aparelhos.md): os logs que o agente lê.
- [Exemplos de projetos](exemplos-de-projetos.md): os projetos que o agente pode rodar.

**Pedido informal.** 
Qualquer pedido pode ir em `say`, nas suas palavras, em português ou inglês, sem acento e do jeito informal: `runner_ask` aceita tudo e escolhe a ferramenta, e cada ferramenta também lê `say` e diz o que entendeu; campos preenchidos valem por cima da frase e a resposta avisa quando os dois divergem. Nenhuma ferramenta devolve erro por causa de como o pedido foi escrito. Campos em português ou com outro nome (`projeto`, `sessao`, `ligados`, `text`), números e sim ou não escritos como texto, `linkTo` como um nome só, "navegador" no lugar de `web`, projeto e sessão pelo nome ou por parte do id: tudo é entendido, e a resposta diz o que foi lido de outro jeito. Sem `session`, vale a única sessão em execução (a resposta diz qual); com mais de uma, a resposta lista as sessões. Quando falta algo ou há mais de uma opção, a resposta é uma pergunta com as opções reais, guarda o que já foi entendido, e a chamada seguinte só acrescenta o que faltou. A pergunta com opções chega ao agente em texto, com as opções numeradas, e ele pergunta a você na própria conversa. Uma ação que apaga nunca roda por palavra solta: sem clareza o agente pergunta, e mesmo com clareza o Runner pede o seu **Permitir**. Erro continua só para falha de verdade: aparelho desconectado, compilação que quebrou.
