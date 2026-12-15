# MCP e canais do agente

O servidor MCP (`src/mcp.mjs`) fala com o núcleo pelo socket local `agent.sock`, que aceita só os canais abaixo (`src/infrastructure/agent-socket.mjs`), validados pelos esquemas da janela (`electron/ipc-schemas.mjs`). Para o uso, veja [Usar com o Claude](../guias/claude.md); para os canais da janela, o [IPC](ipc.md).

O Claude inicia o servidor por `<dataDir>/bin/mcp.mjs`, um iniciador de caminho fixo que o Runner reescreve a cada versão; as pastas de `<dataDir>/runtime` ficam só com a versão atual e a anterior. No `initialize`, o servidor devolve `instructions` curtas: usar `session_run` com as palavras da pessoa e seguir com as ferramentas de tela, captura e logs.

## Ferramentas

`session_run` é a primeira: recebe projeto (id, nome ou pasta, inteiro ou em parte), plataforma e, se a pessoa disse, ambiente, `ref`, aparelho (id, parte do nome, "físico", "emulador" ou "simulador") e projetos ligados (`linkTo`). Resolve cada termo por id, nome inteiro (id, nome ou pasta do checkout), palavras inteiras e, por último, trecho único; com mais de uma opção, devolve os candidatos e para. Ambiente omitido é o único ou o de desenvolvimento. Instala o que o Runner instala, planeja, inicia e espera o app ficar pronto (padrão 120 segundos, até 240; aviso no plano não impede), usando os canais `catalog.list`, `session.options`, `devices.list`, `devices.boot`, `doctor.install`, `session.plan`, `session.start` e `session.list`. Para e diz o que fazer quando o passo é da pessoa (valores, aprovação na janela, aparelho a conectar) ou exige decidir parar outra sessão. Se ainda sobe, `session` sozinho continua a espera; app só compilado, sem aparelho, é dito como tal.

`device_environment` com `kind: environment` e `op: viewport` (só na web) troca o tamanho, a densidade (DPR), o toque e o user agent da página por um aparelho do catálogo (`preset`, ex.: `iphone-17`, `pixel-10`, `ipad-air-11`), por `width` e `height` ou por ambos (o que vier vale por cima do preset), com `scale` ou `fit` para o zoom, sem recarregar; `viewport_reset` volta ao navegador normal. Nenhuma das duas mexe na janela: só a escolha **Janela inteira** da barra de tamanho maximiza a janela do navegador, e sair dela a devolve ao tamanho anterior. O catálogo é `src/contracts/device-presets.json`; a janela usa a mesma operação na barra de tamanho da sessão Web.

`device_view` captura a tela de um aparelho sem abrir sessão (Android conectado e Simulador ligado); onde não dá (iPhone físico, aparelho desligado) responde `VIEW_UNAVAILABLE` com o motivo, o mesmo que `devices_list` traz em `view`. As ferramentas do inspetor distinguem `INSPECTOR_UNAVAILABLE` (a página não oferece a leitura: repetir não muda nada) de `INSPECTOR_FAILED` (não respondeu: chame de novo).

O inspetor da sessão também é do agente, nas três plataformas (o iPhone lê a página pela rota do Live Reload): `inspector_dom` (elementos de um seletor e o CSS calculado), `inspector_storage` (localStorage, sessionStorage, cookies e os bancos: IndexedDB na página e SQLite do app, somente leitura e sobre uma cópia) `inspector_sources` (o depurador do DevTools, que não é aba da janela: scripts, código de um arquivo, breakpoint por arquivo e linha, pausa, continua, passos e avaliação de uma expressão; no iPhone lido pelo agente do Live Reload devolve o motivo de não haver depurador), `inspector_performance` (memória, DOM, listeners e tempo em scripts e layout; `gc` coleta o lixo antes) e `inspector_store` (ações e estados do NgRx ou Redux, com o que cada ação mudou). A janela mostra Elementos, Armazenamento e Store na aba **Inspetor**.

**Palavras da pessoa.** `device_environment`, `inspector_storage`, `inspector_sources` e `session_logs` aceitam `say`, o pedido em português ou inglês, sem acento e sem sintaxe técnica: "deixa sem internet", "internet lenta", "volta a rede", "fonte grande", "gira a tela", "abre o link https://…", "estou em São Paulo", "limpa os dados do app", "mostra o localStorage", "o que tem no banco", "o que deu erro", "as chamadas que falharam", "o log nativo", "põe um breakpoint na linha 40 do app.js", "continua", "roda isso no app: document.title". `evaluate` de `inspector_sources` roda JavaScript na página do app, com o mesmo nível de confiança de `device_act`: o agente já age na página como a pessoa. Vários pedidos num `say` rodam em ordem e a resposta diz o que foi aplicado e o que falhou, com o motivo. Pedido ambíguo ou desconhecido devolve as opções reais, nunca erro mudo. Em sessão de navegador "o que tem no banco" responde com o IndexedDB. O painel **Ambiente** da janela e essas ferramentas usam as mesmas operações do catálogo (`src/domain/device-ops.mjs`); `tests/unit/environment-panel.test.mjs` falha se uma ação do painel não tiver ferramenta.

Toda ferramenta traz as anotações do MCP (`title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint: false`). Só `device_app`, `device_environment`, `devices_delete` e `session_stop` são destrutivas, porque apagam dados do aparelho, o aparelho virtual criado pelo Runner ou a cópia de trabalho da sessão.

Os que a janela também usa têm o mesmo significado; `devices.boot` e `logs.summary` existem só para o agente.

## Canais

| Canais | Uso |
| --- | --- |
| `catalog.list`, `session.options`, `session.linkable`, `git.branches` | Projetos, versões e ligações. |
| `doctor.run`, `doctor.install` | Ferramentas do computador. Com `wait: true`, `doctor.install` espera o fim da instalação (até 4 minutos) e devolve `installed`, `waiting`, `failed` com `code`, `cancelled` ou `started` se ainda roda; repetir a chamada continua esperando. No socket do agente, `android-sdk` e `android-emulator` não aceitam `acceptLicenses`: sem `confirm` o núcleo pede à pessoa na janela e responde `CONFIRMATION_REQUIRED` com o código; só um `confirm` aprovado por ela (uso único, dois minutos) roda a instalação. |
| `devices.list`, `session.plan`, `session.start`, `session.stop`, `session.verify`, `session.rerun`, `session.relink`, `session.list` | Aparelhos e sessões. `session.list` traz `liveReload` (`state`, `code`, `action`), o mesmo campo que a janela lê, e `sessions_list` e `session_summary` o mostram. |
| `logs.query`, `session.request`, `artifact.screenshot`, `artifact.reveal`, `session.capture`, `session.record`, `session.evidence` | Logs, requisições, capturas, o app compilado e evidências. |
| `device.capabilities`, `device.observe`, `device.act`, `device.operate`, `device.wait` | Controle do aparelho. `device.capabilities` diz o estado (`preparing`, `ready`, `failed`, `blocked`, `notfound`, `busy`) com `code`, `reason` e `action`, e `retry: true` recomeça o controle. |
| `devices.models`, `devices.create`, `devices.delete`, `device.openOutside` | Modelos e sistemas para criar um aparelho virtual, criar, apagar (só os que o Runner criou) e abrir o aparelho da sessão fora do Runner; os mesmos canais da janela. |
| `devices.boot` | Só do agente: liga um emulador ou simulador (a mesma função que o início da sessão usa) e devolve `{ id, name, state }`. |
| `install.check`, `install.run`, `install.list`, `install.cancel` | Instalar sem sessão. `app_install` começa a instalar uma Branch (`project`, `environment`, `platform`, `ref`) ou um arquivo (`file` e `device`) e devolve na hora o id da instalação, sem esperar o fim; o app fica completo e independente do Runner (diferente de `session_start` com `ref`, em que o app carrega as telas pelo Runner e a sessão é acompanhada), e a compatibilidade com o aparelho é conferida antes. `app_install_status` consulta uma instalação (`operation`) ou todas e, com `cancel`, cancela a que ainda não chegou ao aparelho. A janela e o agente usam os mesmos canais. |
| `logs.summary` | Só do agente: contagens e os eventos que decidem o próximo passo sobre todo o período filtrado (mesmos filtros de `logs.query`, sem `limit`). |

As mudanças do agente numa sessão (`device.act`, `device.operate`, `session.capture`, `session.record`, `session.evidence`, `session.stop`) gravam uma linha `activity` no log da sessão.

## Lista das 41 ferramentas

Todas as ferramentas do servidor, na ordem em que o Claude as vê. As que mexem em algo do aparelho ou da sessão trazem as anotações do MCP descritas acima. Os guias de uso estão em [Usar com o Claude](../guias/claude.md).

| Ferramenta | Para que serve |
| --- | --- |
| `session_run` | Roda um app pelas palavras da pessoa: acha projeto e ligados, instala o que falta, inicia e espera o app. |
| `session_plan` | Mostra as pendências e devolve o `planDigest` que o início exige. |
| `session_start` | Inicia a sessão com o `planDigest`. |
| `session_stop` | Para a sessão e limpa a cópia de trabalho. |
| `session_verify` | Confere se os processos de uma sessão que não confirmou a parada já terminaram. |
| `session_link` | Troca, numa sessão que roda, a ligação com um projeto entre `local` (o código dele) e `published` (o endereço publicado): só o servidor do app reinicia, na mesma sessão. Acha o projeto pelas palavras da pessoa ("usa o publicado do saúde"). A sessão do projeto ligado continua rodando. |
| `session_rerun` | Roda de novo uma sessão encerrada, com as mesmas escolhas. Com uma sessão igual já em andamento, devolve ela (`existing: true`, com uma nota), como `session_run`. |
| `sessions_list` | Lista as sessões, com tipo (`kind`: Desenvolver, Testar uma branch; a mesma função da lista e do detalhe), estado, versão, porta, aparelho e Live Reload. |
| `session_summary` | Resume a sessão: estado, contagens, erros do console e requisições com falha. |
| `session_logs` | Lê os logs com filtros e continua de onde parou. |
| `session_request` | Abre uma requisição da sessão web por inteiro. |
| `session_screenshot` | Devolve a última captura da sessão. |
| `session_capture` | Tira uma captura da tela do aparelho agora. |
| `session_record_start` | Começa a gravação da tela (uma por sessão). |
| `session_record_stop` | Para a gravação e devolve o caminho do vídeo. |
| `session_artifact` | Devolve o app que a sessão compilou, com caminho e sha256. |
| `session_evidence` | Monta a pasta de evidências para o ticket. |
| `runner_status` | Diz se o Runner está aberto, quantos projetos e sessões ativas há. |
| `projects_list` | Lista os projetos, com ambientes, variantes e plataformas. |
| `project_options` | Mostra branches, tags, ambientes, plataformas e projetos ligados de um projeto. |
| `prerequisites_check` | Confere as ferramentas do computador e devolve só o que falta. |
| `prerequisite_install` | Instala ou conserta uma ferramenta, com confirmação para o Android SDK e o emulador. |
| `devices_list` | Lista os aparelhos de uma plataforma, com se a tela aparece sem sessão. |
| `devices_boot` | Liga um emulador ou simulador e espera ficar pronto. |
| `devices_create` | Cria um emulador ou Simulador com o modelo e o sistema que `devices_list` com `models: true` oferece. |
| `devices_delete` | Apaga um aparelho virtual que o Runner criou, desligado. |
| `device_open_outside` | Abre o aparelho virtual da sessão numa janela própria; o emulador Android só com `restart: true`, porque reinicia. |
| `device_view` | Captura a tela de um aparelho sem abrir sessão. |
| `device_capabilities` | Diz o que o Claude pode fazer no aparelho e o que está limitado, com o motivo. |
| `device_observe` | Lê a tela como árvore de elementos, com referências. |
| `device_act` | Toca, digita, rola, desliza e abre endereços. |
| `device_wait` | Espera um texto, um elemento ou uma página aparecer ou sumir. |
| `device_app` | Abre, fecha, instala, desinstala e limpa dados do app. Apagar pede aprovação. |
| `device_environment` | Muda rede, localização, permissões, tema, tamanho de fonte e outros do aparelho ou da página. |
| `app_install` | Começa a instalar uma Branch ou um arquivo, sem abrir sessão. |
| `app_install_status` | Mostra a etapa de uma instalação, e cancela uma que ainda não chegou ao aparelho. |
| `inspector_dom` | Lê elementos de um seletor e o CSS calculado. |
| `inspector_storage` | Lê localStorage, sessionStorage, cookies e bancos, somente leitura. |
| `inspector_sources` | Usa o depurador do DevTools (não há aba Fontes na janela): scripts, breakpoints, passos e avaliação. |
| `inspector_performance` | Mede memória, DOM, listeners e tempo em scripts e layout. |
| `inspector_store` | Lê ações e estados do NgRx ou Redux, com o que cada ação mudou. |
