# MCP e canais do agente

O servidor MCP (`src/entrypoints/mcp/`, com uma lista de ferramentas por assunto em `tools/`) fala com o núcleo pelo socket local `agent.sock`, que aceita só os canais abaixo (`src/contexts/agents/infrastructure/agent-socket.mjs`), validados pelos esquemas da janela (`electron/ipc/validation/ipc-schemas.mjs`). Para o uso, veja [Usar com o agente](../guias/claude/claude.md); para os canais da janela, o [IPC](ipc.md).

O agente inicia o servidor por `<dataDir>/bin/mcp.mjs`, um iniciador de caminho fixo que o Runner reescreve a cada versão; as pastas de `<dataDir>/runtime` ficam só com a versão atual e a anterior. No `initialize`, o servidor devolve `instructions` curtas: qualquer pedido pode ir em `say`, `runner_ask` aceita tudo, e a pergunta com opções se responde chamando de novo; depois, `session_run` e as ferramentas de tela, captura e logs.

## Entrada única e `say` em toda ferramenta

`runner_ask` recebe só `say` (e `confirm`, para repetir uma ação aprovada) e roteia para a ferramenta certa (`src/entrypoints/mcp/runner-connection/ask-runner.mjs`). As palavras vivem num lugar só, `src/contexts/sessions/domain/plan/intents.mjs`: a tabela `INTENTS` diz, por ferramenta, as palavras que a pedem (em português e inglês, sem acento) e o que a frase dá a ela (`hears`); `route` escolhe a ferramenta mais específica e devolve `many` quando duas empatam. O roteamento é por palavras, sem modelo: pedido que não casa com nada responde com exemplos, e empate vira pergunta ("limpa o cache" pode ser liberar espaço do Runner ou limpar os dados do app). Os nomes dos projetos só são lidos (`catalog.list`) quando as palavras sozinhas não bastam.

Toda ferramenta traz `say` e o `prepare` de `src/entrypoints/mcp/request/prepare/prepare.mjs` preenche com ele o que faltou (plataforma, ref, aparelho, ambiente, porta, caminho, endereço e os campos de cada ferramenta), acha projeto e sessão pelas palavras e responde `Entendi da frase: …`. Os campos estruturados valem por cima e, quando divergem da frase, a resposta diz. `session_run`, `session_logs`, `inspector_storage`, `inspector_sources` e `device_environment` leem `say` por conta própria.

Quando falta algo ou há mais de uma opção, a resposta é uma pergunta comum (sem `isError`) com as opções reais. O servidor guarda o que entendeu por conexão (10 minutos): a chamada seguinte de `runner_ask` só com a resposta ("a dos pagamentos", "os apps antigos") completa o pedido; um pedido novo e claro ignora a pergunta aberta. A pergunta volta no texto da ferramenta: uma linha, as opções reais numeradas com o valor exato a reenviar (`ref: "develop"`), a recomendada primeiro quando houver, e a orientação ao agente de perguntar à pessoa com a própria ferramenta de pergunta e chamar de novo com a resposta. O servidor não abre formulário no cliente.

Um nome nunca é escolhido por semelhança parcial: sessão, aparelho, variante, projeto ligado e ambiente só valem quando o texto casa com clareza (inteiro, por palavras inteiras ou por uma palavra que só um candidato tem); fora disso a resposta pergunta com as opções reais. Entender um nome não tem efeito colateral: nada liga aparelho. Lista vazia onde falta escolha (`items` de `cache_prune`) é falta, não "tudo", e número fora da faixa de um identificador (porta, linha, status) é pergunta; só durações e contagens são trazidas para a faixa.

Ação que apaga ou muda a máquina sempre passa pelo sim da pessoa na janela (`CONFIRMATION_REQUIRED`, igual a `device_app` e `app_install` com arquivo): a primeira chamada devolve o código, a pessoa permite, e a mesma chamada com `confirm` igual ao código age. O código vale para o mesmo pedido, dura 2 minutos e se gasta no primeiro uso.

## Ferramentas

`session_run` é a primeira: recebe o pedido nas palavras da pessoa em `say` ("loja com pagamentos ligado, iphone físico, branch x"; os campos estruturados valem por cima) ou projeto (id, nome ou pasta, inteiro ou em parte), plataforma e, se a pessoa disse, ambiente, `ref`, aparelho (id, parte do nome, "físico", "emulador" ou "simulador") e projetos ligados (`linkTo`). Resolve cada termo por id, nome inteiro (id, nome ou pasta do checkout), palavras inteiras e, por último, trecho único; com mais de uma opção, devolve os candidatos e para. Ambiente omitido é o único ou o de desenvolvimento. Instala o que o Runner instala, planeja, inicia e espera o app ficar pronto (padrão 120 segundos, até 240; aviso no plano não impede), usando os canais `catalog.list`, `session.options`, `devices.list`, `devices.boot`, `doctor.install`, `session.plan`, `session.start` e `session.list`. Para e diz o que fazer quando o passo é da pessoa (valores, aprovação na janela, aparelho a conectar) ou exige decidir parar outra sessão. Se ainda sobe, `session` sozinho continua a espera; app só compilado, sem aparelho, é dito como tal.

`device_environment` com `kind: environment` e `op: viewport` (só na web) troca o tamanho, a densidade (DPR), o toque e o user agent da página por um aparelho do catálogo (`preset`, ex.: `iphone-17`, `pixel-10`, `ipad-air-11`), por `width` e `height` ou por ambos (o que vier vale por cima do preset), com `scale` ou `fit` para o zoom, sem recarregar; `viewport_reset` volta ao navegador normal. Nenhuma das duas mexe na janela: só a escolha **Janela inteira** da barra de tamanho maximiza a janela do navegador, e sair dela a devolve ao tamanho anterior. O catálogo é `src/contracts/devices/device-presets.json`; a janela usa a mesma operação na barra de tamanho da sessão Web.

`device_view` captura a tela de um aparelho sem abrir sessão (Android conectado e Simulador ligado); onde não dá (iPhone físico, aparelho desligado) responde `VIEW_UNAVAILABLE` com o motivo, o mesmo que `devices_list` traz em `view`. As ferramentas do inspetor distinguem `INSPECTOR_UNAVAILABLE` (a página não oferece a leitura: repetir não muda nada) de `INSPECTOR_FAILED` (não respondeu: chame de novo).

`phone_mirror` usa a página Espelhamento. `list` chama `mirror.phones` e, sem nenhum Android, `devices.nearby`, que diz o próximo passo da pessoa em `androidMissing`; as outras ações (`show`, `hide`, `capture`, `record_start`, `record_stop`) chamam `mirror.control`, que pede à janela a mesma ação do botão. `show` e `hide` devolvem quem ficou na tela (`showing`); `capture` e `record_stop`, o arquivo. Com mais celulares prontos do que o limite e sem `device`, responde `MIRROR_CHOICE_NEEDED` com os nomes; janela que não responde em 45 segundos vira `WINDOW_NOT_ANSWERING`.

O inspetor da sessão também é do agente, nas três plataformas (o iPhone lê a página pela rota do Live Reload): `inspector_dom` (elementos de um seletor e o CSS calculado), `inspector_storage` (localStorage, sessionStorage, cookies e os bancos: IndexedDB na página e SQLite do app, somente leitura e sobre uma cópia) `inspector_sources` (o depurador do DevTools, que não é aba da janela: scripts, código de um arquivo, breakpoint por arquivo e linha, pausa, continua, passos e avaliação de uma expressão; no iPhone lido pelo agente do Live Reload devolve o motivo de não haver depurador), `inspector_performance` (memória, DOM, listeners e tempo em scripts e layout; `gc` coleta o lixo antes) e `inspector_store` (ações e estados do NgRx ou Redux, com o que cada ação mudou). A janela mostra Elementos, Armazenamento e Store na aba **Inspetor**.

**Palavras da pessoa.** `device_environment`, `inspector_storage`, `inspector_sources` e `session_logs` aceitam `say`, o pedido em português ou inglês, sem acento e sem sintaxe técnica: "deixa sem internet", "internet lenta", "volta a rede", "fonte grande", "abre o link https://…", "estou em São Paulo", "limpa os dados do app", "mostra o localStorage", "o que tem no banco", "o que deu erro", "as chamadas que falharam", "o log nativo", "põe um breakpoint na linha 40 do app.js", "continua", "roda isso no app: document.title". `evaluate` de `inspector_sources` roda JavaScript na página do app, com o mesmo nível de confiança de `device_act`: o agente já age na página como a pessoa. Vários pedidos num `say` rodam em ordem e a resposta diz o que foi aplicado e o que falhou, com o motivo. Pedido ambíguo ou desconhecido devolve as opções reais, nunca erro mudo. Em sessão de navegador "o que tem no banco" responde com o IndexedDB. O painel **Ambiente** da janela e essas ferramentas usam as mesmas operações do catálogo (`src/contexts/devices/domain/control/environment/device-ops.mjs`); `tests/unit/devices/domain/control/environment/environment-panel.test.mjs` falha se uma ação do painel não tiver ferramenta.

Toda ferramenta traz as anotações do MCP (`title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint: false`). São destrutivas (`destructiveHint`) `device_app`, `device_environment`, `devices_delete`, `session_stop`, `cache_prune`, `session_remove`, `port_free`, `project_remove`, `contract_save` e `runner_ask`, porque apagam dados do aparelho, o aparelho virtual criado pelo Runner, a cópia de trabalho da sessão, dados do Runner, sessões, o programa de uma porta, um projeto da lista ou o arquivo de configuração, ou chegam a elas. `cache_estimate`, `contract_read` e `project_variables` só leem.

Os que a janela também usa têm o mesmo significado; `devices.boot` e `logs.summary` existem só para o agente.

## Pedido informal

Antes de qualquer ferramenta rodar (`src/entrypoints/mcp/request/prepare/prepare.mjs`), os argumentos são lidos com tolerância: nomes de campo em português ou sinônimos (`projeto`, `sessao`, `ligados`, `text` para `say`), tipos coagidos quando o sentido é claro (`"120"`, `"sim"`, `linkTo` como texto ou lista de textos), valores de enum por palavra (`navegador`, `iphone`), projeto por id, nome, pasta ou parte (`src/shared/domain/values/choice/resolution.mjs`, a mesma regra de `session_run`), aparelho por "físico", "emulador" ou nome, e sessão por id, começo do id ou nome do projeto; sem `session`, a única sessão em execução. O `say` de `session_run` é lido por `src/shared/domain/sessions/words/run-words.mjs`. O que não dá para usar, o que falta e o que tem mais de uma opção voltam como resposta comum (não `isError`) com a pergunta e as opções do Runner; `isError` fica para falhas reais.

## Canais

| Canais | Uso |
| --- | --- |
| `code.find` | Onde cada termo está no código. Lê com o Git a pasta do projeto ou, numa sessão de branch, o commit que ela roda; nunca escreve, e deixa fora arquivos ignorados, gerados, de teste e de segredo. |
| `screens.known`, `screens.change` | O que o agente lembra das telas de um projeto. `screens.known` recebe `repositoryId` e devolve `paths` (`name`, `steps`, `from`, `savedAt`, `changed`) e `notices` (`id`, `see`, `tap`, `on`). `screens.change` recebe também `op`: `notice_add` (`see`, `tap`; nasce desligado), `notice_on`, `notice_off` e `notice_remove` (`id`), `path_remove` (`name`); devolve o mesmo, já com a mudança. O que grava, apaga, compra ou aceita algo é recusado com `NOTICE_REFUSED`. A janela não usa estes canais. |
| `catalog.list`, `session.options`, `session.linkable`, `git.branches` | Projetos, versões e ligações. |
| `doctor.run`, `doctor.install` | Ferramentas do computador. Com `wait: true`, `doctor.install` espera o fim da instalação (até 4 minutos) e devolve `installed`, `waiting`, `failed` com `code`, `cancelled` ou `started` se ainda roda; repetir a chamada continua esperando. No socket do agente, `android-sdk` e `android-emulator` não aceitam `acceptLicenses`: sem `confirm` o núcleo pede à pessoa na janela e responde `CONFIRMATION_REQUIRED` com o código; só um `confirm` aprovado por ela (uso único, dois minutos) roda a instalação. |
| `devices.list`, `session.plan`, `session.start`, `session.stop`, `session.verify`, `session.rerun`, `session.relink`, `session.list` | Aparelhos e sessões. `session.list` traz `liveReload` (`state`, `code`, `action`), o mesmo campo que a janela lê, e `sessions_list` e `session_summary` o mostram. |
| `logs.query`, `session.request`, `artifact.screenshot`, `artifact.reveal`, `session.capture`, `session.record`, `session.evidence` | Logs, requisições, capturas, o app compilado e evidências. |
| `device.capabilities`, `device.observe`, `device.act`, `device.flow`, `device.operate`, `device.wait` | Controle do aparelho. `device.flow` faz até 20 passos em ordem, confere a permissão **Agente pode tocar e digitar** a cada um e para no primeiro que falha, em no máximo 3 minutos. `device.capabilities` diz o estado (`preparing`, `ready`, `failed`, `blocked`, `notfound`, `busy`) com `code`, `reason` e `action`, e `retry: true` recomeça o controle. |
| `devices.models`, `devices.create`, `devices.delete`, `device.openOutside`, `device.closeOutside`, `device.restartDevice`, `device.startOver` | Modelos e sistemas para criar um aparelho virtual, criar, apagar (só os que o Runner criou), abrir e fechar a janela do aparelho da sessão, ligar o aparelho virtual de novo e começar o app do zero (este pede o sim da pessoa na janela: `confirm`); os mesmos canais da janela. |
| `devices.boot` | Só do agente: liga um emulador ou simulador (a mesma função que o início da sessão usa) e devolve `{ id, name, state }`. |
| `install.check`, `install.run`, `install.list`, `install.cancel` | Instalar sem sessão. `app_install` começa a instalar uma Branch (`project`, `environment`, `platform`, `ref`) ou um arquivo (`file` e `device`) e devolve na hora o id da instalação, sem esperar o fim; o app fica completo e independente do Runner (diferente de `session_start` com `ref`, em que o app carrega as telas pelo Runner e a sessão é acompanhada), e a compatibilidade com o aparelho é conferida antes. `app_install_status` consulta uma instalação (`operation`) ou todas e, com `cancel`, cancela a que ainda não chegou ao aparelho. A janela e o agente usam os mesmos canais. |
| `logs.summary` | Só do agente: contagens e os eventos que decidem o próximo passo sobre todo o período filtrado (mesmos filtros de `logs.query`, sem `limit`). |
| `cache.estimate`, `cache.prune` | Liberar espaço, os mesmos canais da tela. `cache_prune` leva `groups` das categorias (`CLEANUP_ITEMS` em `src/shared/domain/values/size/disk-groups.constants.mjs`, as mesmas da janela) e pede aprovação (`op: cache_prune`). |
| `session.remove`, `process.stopPortOwner`, `catalog.remove`, `contract.save`, `session.share`, `update.apply` | Pedem aprovação da pessoa quando vêm do agente (`remove_sessions`, `stop_port`, `remove_project`, `save_contract`, `share_session`, `apply_update`). Do agente, `process.stopPortOwner` leva só `port`: o núcleo acha o programa, mostra o nome na janela e, se a porta é de uma sessão do Runner, devolve o id dela; a porta do próprio Runner, do programa que o abriu, do adb (5037) e dos emuladores (5554 a 5585) responde `PORT_OWNER_PROTECTED`. A aprovação de `remove_sessions` mostra os nomes das sessões. `session.share` só pede aprovação ao abrir. |
| `catalog.add`, `contract.read`, `secrets.status`, `install.remove` | Cadastrar a pasta de um projeto, ler o contrato, ver os nomes das variáveis (nunca os valores) e tirar uma instalação da lista. |
| `update.check`, `update.prepare`, `update.apply`, `update.status` | Atualizar o Runner. `update.status` só existe para o agente: devolve a etapa da preparação (`starting`, `download`, …, `ready` ou `failed` com `code`), a mesma que a janela recebe por `update.progress`. |

As mudanças do agente numa sessão (`device.act`, `device.operate`, `session.capture`, `session.record`, `session.evidence`, `session.stop`) gravam uma linha `activity` no log da sessão.

## O que fica só com a pessoa

Canais da janela que o agente não alcança, e por quê:

| Canais | Motivo |
| --- | --- |
| `secrets.set`, `secrets.reveal`, `secrets.importEnv`, `secrets.exportEnv` | Valores de variáveis e segredos ficam fora do agente. `project_variables` mostra só o nome e se está preenchida, e a pessoa preenche na aba **Variáveis**. |
| `settings.get`, `settings.set` | Registro npm e hosts permitidos mudam o que o Runner baixa e acessa: só a pessoa, em **Ajustes**. |
| `agents.status`, `agents.connect`, `agents.disconnect`, `agents.access`, `agents.grant`, `agents.watch`, `agents.activity` | É a própria conexão e as permissões do agente com o Runner: o agente não se autoriza. |
| `device.approve` | É o sim da pessoa; não existe no socket do agente. |
| `inspector.open`, `inspector.close`, `inspector.pause`, `inspector.pick` | Estado visual do inspetor e seleção com o ponteiro na janela; o agente usa `inspector_dom`, `inspector_sources` e as outras. |
| `device.stream`, `device.touch`, `device.viewport`, `device.location`, `device.powerOff`, `recording.*`, `session.page`, `session.navigate` | Transmissão e toque da imagem na janela (o agente usa `device_observe`, `device_act`, `device_environment` e `session_record_*`) e o botão de desligar o emulador. |
| `projects.inspect`, `projects.draft`, `files.pick`, `files.reveal`, `prerequisites.catalog`, `install.match`, `session.match`, `session.requestSave`, `devices.watch`, `app.relaunch`, `update.progress` | Diálogos de arquivo e eventos da janela. `catalog.add` valida a pasta e `contract_read` traz o rascunho; o catálogo de ferramentas é o que `prerequisites_check` já devolve. |

## Lista das 59 ferramentas

Todas as ferramentas do servidor, na ordem em que o agente as vê. As que mexem em algo do aparelho ou da sessão trazem as anotações do MCP descritas acima. Os guias de uso estão em [Usar com o agente](../guias/claude/claude.md).

| Ferramenta | Para que serve |
| --- | --- |
| `runner_ask` | Entrada única: o pedido nas palavras da pessoa vai para a ferramenta certa; faltando algo, responde com a pergunta e as opções reais. |
| `session_run` | Roda um app pelas palavras da pessoa: acha projeto e ligados, instala o que falta, inicia, espera o app e, com o controle já ligado, devolve a primeira tela lida (nunca liga o controle para isso). |
| `session_plan` | Mostra as pendências e devolve o `planDigest` que o início exige. |
| `session_start` | Inicia a sessão com o `planDigest`. |
| `session_stop` | Para a sessão e limpa a cópia de trabalho. Desliga o emulador ou simulador que o Runner ligou para ela, se nenhuma outra sessão o usa; aparelho que já estava ligado e aparelho físico ficam como estavam. |
| `session_verify` | Confere se os processos de uma sessão que não confirmou a parada já terminaram. |
| `session_link` | Troca, numa sessão que roda, a ligação com um projeto entre `local` (o código dele) e `published` (o endereço publicado): só o servidor do app reinicia, na mesma sessão. Acha o projeto pelas palavras da pessoa ("usa o publicado do pagamentos"). A sessão do projeto ligado continua rodando. |
| `session_rerun` | Roda de novo uma sessão encerrada, com as mesmas escolhas. Com uma sessão igual já em andamento, devolve ela (`existing: true`, com uma nota), como `session_run`. |
| `sessions_list` | Lista as sessões em execução (`all: true` inclui as que terminaram; sem ele, a resposta diz quantas ficaram de fora), com `links` (por projeto ligado, `source` `código local` ou `publicado`, com branch e commit), com pasta do projeto (`folder`), tipo (`kind`: Desenvolver, Testar uma branch; a mesma função da lista e do detalhe), estado, versão, porta, aparelho e Live Reload. |
| `session_summary` | Resume a sessão: estado, de onde vem cada parte do código (branch, commit e arquivos alterados da pasta, projetos ligados e o que vem do endereço publicado), contagens, pasta do projeto, erros do console e requisições com falha. |
| `session_logs` | Lê os logs com filtros e continua de onde parou. Sem filtro de origem ou de requisição, os arquivos do app que carregaram com sucesso (script, estilo, fonte, imagem) vêm só contados. A resposta tem até 20 mil caracteres: linha enorme vem cortada, com o id que a traz inteira, e o que não coube vem dito. A pilha vem com arquivo:linha do código do app quando o servidor da sessão serve o source map (`file.js.map` ou o endereço que o script anuncia); sem ele, uma linha avisa e as posições são do arquivo servido. |
| `session_request` | Abre uma requisição da sessão (navegador, Android ou iPhone) por inteiro, com a pilha de quem a chamou (iniciador) quando o aparelho informa. |
| `session_screenshot` | Devolve a última captura da sessão; sem nenhuma guardada, mostra a tela agora, sem salvar arquivo nem ligar o controle do aparelho. |
| `session_capture` | Tira uma captura da tela do aparelho agora. |
| `session_record_start` | Começa a gravação da tela (uma por sessão), com o passo a passo; `steps: false` grava só o vídeo. No iPhone físico, a janela do Runner abre a sessão e grava a imagem dela. |
| `session_record_stop` | Para a gravação e devolve o caminho do vídeo (`file`) e do passo a passo (`steps`). |
| `session_artifact` | Devolve o app que a sessão compilou, com caminho e sha256. |
| `session_evidence` | Monta a pasta de evidências e devolve `result` (aprovado, reprovado ou incompleto, com a conta dos passos conferidos), `dir`, `ticket` (texto pronto para colar), `attach` (o que anexar) e `internal` (o que não sai do time). `notVerified` lista o que ficou de fora: o resultado fica incompleto. |
| `project_screens` | Caminhos salvos e avisos conhecidos de um projeto: `list`, `notice_add` (nasce desligado), `notice_on`, `notice_off`, `notice_remove`, `path_remove`. |
| `code_find` | Acha no código, de uma vez, os textos da tela, rotas, chamadas e erros: até 3 lugares por termo, com arquivo, linha, trecho e motivo. Texto que vem de tradução leva a quem usa a chave. Com `follow`, segue tela, componente, serviço, chamada e servidor: procura o servidor nos projetos cadastrados e nas pastas com Git ao lado deles; `server` indica a pasta quando a pessoa disser. |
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
| `device_close_outside` | Traz o aparelho de volta para dentro do Runner: o Simulador fecha o app Simulator com todas as janelas dele (os outros simuladores continuam ligados e só perdem a janela; o fechamento não usa Apple Events); o emulador Android só com `restart: true`, porque reinicia sem janela. |
| `device_restart` | Liga de novo o aparelho virtual (emulador ou Simulador) que desligou, sem janela, e abre o app. |
| `device_start_over` | Começa o app da sessão do zero no aparelho (Android, Simulador e iPhone): sai do aparelho com os dados, o build da sessão é instalado de novo e abre. Apaga dados: pede o sim da pessoa na janela (`confirm`). |
| `device_view` | Captura a tela de um aparelho sem abrir sessão. |
| `phone_mirror` | Espelha celulares de verdade lado a lado, sem projeto nem sessão: lista, mostra, tira, captura e grava todos num arquivo só. Num iPhone sem cabo, diz à pessoa para escolher o Runner em Espelhar Tela. |
| `device_capabilities` | Diz o que o agente pode fazer no aparelho e o que está limitado, com o motivo, e a bateria do celular (`battery`: `level`, `charging` e, abaixo de 30% fora do carregador, `warning`). |
| `device_observe` | Lê a tela como árvore de elementos, com referências. Sem `maxNodes`, listas com mais de 20 itens parecidos vêm resumidas; com ele, vêm inteiras até o número pedido. Só o que se toca traz a posição. |
| `device_act` | Toca, digita, rola, desliza e abre endereços. O nome vale em palavras inteiras ("Pagar" nunca toca em "Apagar conta"), e a mesma regra vale para o que se espera na tela. Com `target`, `near` e `inside` escolhem entre elementos de mesmo nome. A resposta traz o que entrou e saiu da tela, o título, o diálogo aberto e, no toque por ponto, o que havia nele; com `expect`, diz se o texto esperado apareceu. "A tela não mudou" só é dito depois de uma segunda olhada. No iPhone, digitar confere se o campo mudou e tenta de novo uma vez antes de responder `TYPE_NO_EFFECT`. Com uma notificação sobre o topo do app, no Android e no iPhone, o toque ali primeiro a recolhe para a central de notificações, sem abri-la. Rolar nunca aciona os gestos das bordas da tela. |
| `device_flow` | Faz até 20 passos numa chamada (ações de `device_act` ou esperas) e para no primeiro que não der certo, com o motivo, o tempo de cada passo, a tela final e os erros e chamadas que falharam durante os passos. Em `any`, a primeira alternativa é a esperada: outra para o lote com `OTHER_ENDING`. `check` dá nome ao que o lote confere e grava resultado, tempo e print no relatório; o mesmo nome substitui o anterior. `saveAs` guarda no projeto o caminho que deu certo; `goTo`, no lugar de `steps`, refaz um caminho salvo a partir da tela atual. Não apaga dados. |
| `device_wait` | Espera um texto, um elemento ou uma página aparecer ou sumir. `any` recebe alternativas e diz qual veio. Um diálogo com botão e a tela parada por 5 s encerram a espera com `DIALOG_OPEN`. `TIMEOUT` traz o título, o diálogo aberto, o nome mais parecido e, na espera pela tela parada, o que está mexendo. `gone` só responde que sumiu com a tela do app lida por inteiro; senão, devolve `TIMEOUT` com o motivo. |
| `device_app` | Abre, fecha, instala, desinstala e limpa dados do app. Apagar pede aprovação. |
| `device_environment` | Muda rede, localização, permissões, tema, tamanho de fonte e outros do aparelho ou da página. `system` `add_file` entrega um arquivo deste computador: direto no campo de anexo da página, em todo aparelho; sem campo, na galeria ou nos arquivos do emulador, do celular Android e do Simulador. `remove_files` tira essas cópias (no Simulador, as fotos ficam). |
| `app_install` | Começa a instalar uma Branch ou um arquivo, sem abrir sessão. |
| `app_install_status` | Mostra a etapa de uma instalação, e cancela uma que ainda não chegou ao aparelho. |
| `inspector_dom` | Lê elementos de um seletor e o CSS calculado; com `component`, diz o componente que desenha cada elemento quando o framework expõe (Angular, React e Vue em desenvolvimento). |
| `inspector_storage` | Lê localStorage, sessionStorage, cookies e bancos; grava e apaga chaves do localStorage e do sessionStorage. |
| `inspector_sources` | Usa o depurador do DevTools (não há aba Fontes na janela): scripts, breakpoints, passos e avaliação. |
| `inspector_performance` | Mede memória, DOM, listeners, tempo em scripts e layout, carregamento, primeira pintura, recursos e quadros por segundo; o que o aparelho não informa vem vazio. |
| `inspector_store` | Lê ações e estados do NgRx ou Redux, com o que cada ação mudou. |
| `cache_estimate` | Quanto o Runner ocupa por categoria e quanto dá para liberar agora. |
| `cache_prune` | Libera espaço das categorias escolhidas, com aprovação da pessoa. |
| `session_remove` | Exclui sessões paradas da lista (nunca uma em execução), com aprovação. |
| `port_free` | Encerra o programa que ocupa uma porta (ou diz qual sessão a usa), com aprovação. |
| `project_add` | Cadastra a pasta de um projeto; a pasta só é lida. |
| `project_remove` | Tira um projeto da lista, com aprovação; a pasta fica. |
| `contract_read` | Lê o `.mobile-runner.json` de uma versão, com o rascunho se ainda não há arquivo. |
| `contract_save` | Grava o `.mobile-runner.json`, validado como a tela valida, com aprovação. |
| `project_variables` | Quais variáveis o projeto pede e quais faltam (só nomes). |
| `runner_update` | Confere, prepara e troca a versão do Runner, com aprovação e sem sessão em andamento. |
| `session_share` | Abre ou fecha o compartilhamento de uma sessão web na rede, com aprovação ao abrir. |
