# Referência IPC

O renderer da janela se comunica com o processo Electron por `window.runner.invoke` e recebe eventos por `window.runner.on`. O conjunto permitido está em `electron/ipc-channels.mjs`. A validação dos argumentos está em `electron/ipc-schemas.mjs`. Consulte o schema antes de acrescentar uma chamada.

| Área | Canais disponíveis |
| --- | --- |
| Ferramentas do computador | `doctor.run`, `doctor.install`, `prerequisites.catalog` |
| Projetos e inspeção | `catalog.list`, `catalog.add`, `catalog.remove`, `contract.read`, `contract.save`, `projects.inspect`, `projects.draft`, `git.branches` |
| Sessões | `session.plan`, `session.match`, `session.start`, `session.stop`, `session.remove`, `session.verify`, `session.rerun`, `session.relink`, `session.share`, `session.list`, `session.linkable`, `session.options` |
| Logs | `logs.query`, `session.request`, `session.requestSave` |
| Dados e opções | `secrets.set`, `secrets.status`, `secrets.importEnv`, `secrets.exportEnv`, `secrets.reveal`, `settings.get`, `settings.set`, `cache.prune`, `cache.estimate`, `files.pick`, `files.reveal`, `process.stopPortOwner` |
| Aparelho e artefatos | `devices.list`, `devices.models`, `devices.create`, `devices.delete`, `device.openOutside`, `device.view`, `artifact.reveal`, `artifact.screenshot`, `device.stream`, `device.act`, `device.touch`, `device.capabilities`, `device.approve`, `device.viewport`, `device.operate`, `inspector.open`, `inspector.close`, `inspector.pick`, `device.location`, `inspector.pause`, `inspector.performance`, `inspector.storage`, `inspector.store`, `session.page`, `session.navigate`, `device.powerOff`, `recording.check`, `recording.append`, `recording.save` |
| Instalar sem sessão | `install.check`, `install.match`, `install.run`, `install.list`, `install.cancel`, `install.remove` |
| Atualização do Runner | `update.check`, `update.prepare`, `update.apply`, `app.relaunch` |
| Agente | `agents.status`, `agents.connect`, `agents.disconnect`, `agents.activity`, `agents.access`, `agents.grant`, `agents.watch` |
| Runner Copiloto | `copiloto.status`, `copiloto.install`, `copiloto.remove` |

## Espaço em disco

- `cache.estimate` `{ groups }` só mede: devolve `groups[id] = { bytes, freed }` (`bytes` é o que o grupo ocupa; `freed` é o que sairia, e `blocked: 'live-session'` quando uma sessão em andamento impede). Aceita os mesmos grupos de `cache.prune` (`REMOVABLE_GROUPS`, em `src/domain/disk-groups.mjs`); `blocked: 'in-use'` diz que um emulador ligado segura o grupo. A tela chama um grupo por vez, em paralelo.
- `cache.prune` `{ groups }` apaga só os grupos removíveis (`sessions`, `artifacts`, `dependencies`, `installerCaches`, `gitCache`, `nodeRuntimes`, `androidSdk`, `jdks`, `iosTools`, `oldVersions`), os mesmos da CLI (`cache prune --groups`); a tela envia a lista dos grupos de cada item escolhido (por exemplo, "Dependências dos projetos" envia `dependencies`, `installerCaches` e `gitCache`), e `sessions`, `artifacts` e `oldVersions` são limpos sozinhos pelo núcleo. Devolve `bytesFreed`, `groups[id].freed` e `failed: [{ group, name, code }]` com o que o sistema negou remover.

## Atualização do Runner

- `update.prepare` `{ version }` e `update.apply` `{}` respondem na hora (`{ status: 'started' }`); o resultado chega pelo evento update.progress `{ step }`: `download`, `dependencies`, `build` e `ready` na preparação; `applied` `{ installedVersion }` quando a nova versão está no lugar (o processo principal reinicia o Runner logo depois) ou `failed` `{ code }`. Nenhuma das duas tem prazo de espera: um disco lento não vira erro de demora.

## Controle do aparelho na janela

- `device.act` é o toque, o gesto e a tecla da pessoa no canvas; o núcleo não grava a ação dela na atividade do agente. Se o núcleo recusa, o erro leva `reason`, e a janela mostra esse motivo no aviso da tela (por exemplo, letra com acento num campo nativo do Android).
- `device.touch` `{ sessionId, phase, x, y }` (`phase`: `down`, `move`, `up` ou `cancel`; `x` e `y` em pixels do aparelho) é um evento do dedo que acompanha o ponteiro da pessoa, só da janela (o agente usa `device.act`, que no Android passa pelo mesmo injetor). Vai direto ao aparelho, sem esperar a fila dos gestos; a janela manda um por vez, em ordem, e junta os `move` (no máximo um em voo, só o último ponto espera). Recusado com `OPERATION_UNSUPPORTED` e `reason` quando o aparelho não segue o dedo ao vivo; aí a janela envia o gesto ao soltar, como no iPhone.
- `install.check` `{ path, device }` lê o .apk, .ipa ou .app e diz, antes de instalar, se serve ao aparelho (`problem` é um código de erro: plataforma, processador, versão do sistema, Simulador × iPhone, perfil de assinatura); o que não dá para ler no arquivo não bloqueia.
- `install.match` recebe o mesmo pedido de `install.run` e devolve `{ key, kind, request }`: a chave da fila e o pedido como o núcleo o resolve (o aparelho escolhido, no Automático), lido uma vez por escolha, porque lê o arquivo e os aparelhos. A Nova sessão deriva dali, da lista de instalações que já acompanha, a que está em andamento com exatamente esse pedido (mesma chave e mesmo `request`, em qualquer ordem dos campos) e a última que terminou com ele, pela mesma regra com que `install.run` devolve a que já existe (`metBy`); assim mostra **Instalando…** ou **Instalar de novo** sem perguntar de novo a cada evento.
- `session.match` recebe o intent de `session.plan` e devolve `{ running }`: a sessão em andamento (ou ainda sendo aceita) que já é exatamente essa escolha: mesmo projeto, código até o commit (uma branch que ganhou commit é outra sessão), ambiente, variante, plataforma, projetos ligados e, em aparelho, o mesmo aparelho (pelo id; o Automático é o aparelho virtual que o início escolheria, nunca um físico) e o mesmo perfil do Android; ou `null`. `session.start` e `session.rerun` com essa escolha não abrem outra, nem quando chegam juntos: devolvem `{ id, state, existing: true }` da que existe, e `session.plan` traz `running` com ela, de onde o `session_run` do MCP faz o mesmo. A Nova sessão pergunta de novo quando a escolha ou o estado de qualquer sessão muda (o evento session.changed).
- `install.run` `{ intent }` (Branch: o mesmo intent de `session.plan`, com `sourceMode: 'ref'` e Android ou iPhone) ou `{ path, device, androidUser? }` (arquivo) cria a instalação e devolve na hora `{ operationId, operation }`; o trabalho segue por trás, sem sessão, sem observador e sem Live Reload. O aparelho é escolhido ao criar (Automático grava o aparelho escolhido na própria operação); sem aparelho, `INSTALL_NO_DEVICE`. Pedir a mesma instalação para o mesmo aparelho devolve a que está ativa; outra para o mesmo aparelho espera (`QUEUED`); aparelhos diferentes andam juntos.
- `install.list` `{ operationId? }` devolve `{ operations }`, da mais nova para a mais antiga, cada uma com `id`, `state` (`QUEUED`, `PREPARING`, `BUILDING`, `INSTALLING`, `VALIDATING`, `DONE`, `FAILED`, `CANCELLED`, `UNKNOWN`), `device`, `source`, `request` (o que `install.run` precisa para tentar de novo), `error` (código), `warning` (instalou, mas o app não ficou aberto: `INSTALL_OPENED_AND_CLOSED`, `INSTALL_NOT_OPENED` ou `INSTALL_OPEN_CANCELLED`, quando a abertura foi cancelada), `cleanupFailed` (`true` quando o app ficou instalado e só a limpeza dos temporários falhou; vale junto com `warning`) e `log` (etapas reais com hora). `install.cancel` `{ operationId }` para o que ainda não chegou ao aparelho (`QUEUED`, `PREPARING`, `BUILDING`); em `INSTALLING` a instalação termina e a operação volta como está; em `VALIDATING` (o app já está no aparelho) o cancelamento só interrompe a abertura e a operação termina `DONE` com `warning: INSTALL_OPEN_CANCELLED`. O evento de instalação (nome install.state, payload: a operação) sai a cada etapa; `devices.watch` `{ on }` liga o evento de aparelhos (devices.changed), que avisa quando um aparelho entra ou sai.
- `device.operate` `{ sessionId, kind, op, params? }` aplica uma operação do aparelho (o catálogo de `device_environment` e `device_app`) pela pessoa: sem código de aprovação, porque a janela confirma antes o que apaga dados. `device.capabilities` aceita `open: true` para a janela abrir o controle da sessão e ler o que cada operação aceita (`changes`), e `retry: true` para recomeçar o controle da sessão e ler de novo (o agente do aparelho fecha e abre outra vez; a sessão não reinicia). `inspector.performance` `{ sessionId, gc? }` devolve memória, DOM e tempos da página.
- `device.viewport` `{ sessionId, params?, reset?, window? }` muda o tamanho, a densidade, o toque e o user agent da página de uma sessão Web, sem recarregar (CDP `Emulation`); `params` são os da operação `viewport` do grupo `environment` (`preset`, `width`, `height`, `deviceScaleFactor`, `mobile`, `touch`, `userAgent`, `scale`, `fit`) e `reset` volta ao navegador normal. `window` (`maximize` ou `restore`) é só da janela: **Janela inteira** envia `reset` com `maximize` e qualquer outra escolha envia `restore`; as operações do agente não mexem na janela. O agente usa a mesma operação por `device_environment`.
- `inspector.pick` `{ sessionId, action, x?, y? }` com `action` `hover`, `select` ou `stop`: seletor de elemento na tela espelhada do aparelho. `hover` contorna na página o elemento sob o ponto (`DOM.getNodeForLocation` e `Overlay.highlightNode`), `select` o entrega ao painel Elementos como se tivesse sido escolhido lá (`Overlay.inspectNodeRequested`) e `stop` tira o contorno. `x` e `y` estão nas unidades da tela (pixels de captura; pontos no iPhone). Recusa com `INSPECTOR_UNAVAILABLE` e o motivo quando a página não informa o elemento sob um ponto.
- `device.location` `{ sessionId }` devolve `{ latitude, longitude }` quando a plataforma sabe onde está (Android: a última posição conhecida do `dumpsys location`; navegador: a geolocalização da página, emulada ou real) ou `{ reason }` quando não (Simulador e iPhone não informam a posição). Nunca inventa um valor.
- `inspector.pause` `{ sessionId, paused }` para a alimentação do frontend do DevTools enquanto a aba Inspetor está fora de vista (o frontend continua conectado) e, ao voltar, retoma e manda o frontend ler o documento de novo.
- `session.page` `{ sessionId }` devolve `{ url, webview, canGoBack, canGoForward }`: onde está a página do app (histórico do WebView ou da janela web) para a barra do app. A janela não pergunta de tempos em tempos: o núcleo emite o evento `session.page` quando o app navega (o coletor ouve `Page.frameNavigated` e `Page.navigatedWithinDocument`) e a janela lê de novo.
- `session.navigate` `{ sessionId, action, url? }` com `action` `back`, `forward`, `reload` ou `go`: usa o histórico e a navegação do WebView (CDP) quando há WebView; sem WebView, `back` é a tecla Voltar do aparelho. `go` com http(s) navega o app; um esquema do app abre como deep link (`app.open_url`); na web só http(s) vale.
- `devices.models` `{ platform }` devolve `{ models, systems, need? }`: os modelos (`id`, `name`, `family`, `size` quando a ferramenta informa, `systems` com os sistemas que o modelo roda) e os sistemas que as ferramentas oferecem agora; `need` (`android-emulator` ou `ios-simulator-runtime`) diz o que instalar quando não há sistema. `devices.create` `{ platform, model, system }` cria o aparelho com ids dessa lista (conferidos de novo no núcleo) e devolve `{ id, name }`, o id que `devices.list` mostra; falha com `DEVICE_MODEL_INVALID` ou `DEVICE_CREATE_FAILED`. `devices.delete` `{ platform, device }` apaga só o que o Runner criou (`created: true` em `devices.list`) e desligado (`DEVICE_NOT_OWN`, `DEVICE_IN_USE`). `device.openOutside` `{ sessionId, restart? }` abre o aparelho virtual da sessão fora do Runner: o Simulador abre direto; o emulador Android reinicia com janela e a sessão instala o app de novo, e só com `restart: true` (sem ele, `DEVICE_RESTART_REQUIRED`; um emulador que já tem janela responde `{ opened: true, alreadyOpen: true }` e nada reinicia); o aparelho físico recusa com `DEVICE_OPEN_UNSUPPORTED`. Dois pedidos juntos viram um só reinício.
- `devices.list` devolve em cada aparelho `view` (`{ available: true }` ou `{ available: false, reason }`), a capacidade de captura de tela sem sessão que o adaptador declara.
- `device.view` `{ platform, device, action }` captura a tela de um aparelho sem sessão e devolve `{ dataUrl }` (usada pelo agente). Aparelho sem a capacidade recusa com `VIEW_UNAVAILABLE` e o motivo.
- Os canais `inspector.*` falham com `INSPECTOR_UNAVAILABLE` (a página ou o aparelho não oferece a leitura; o motivo vem em `reason`, repetir não muda nada) ou `INSPECTOR_FAILED` (a página não respondeu; tentar de novo pode funcionar). A janela e o MCP leem o mesmo código.
- `inspector.open` `{ sessionId }` liga o inspetor da sessão e devolve `{ url, via }`: o endereço (só no 127.0.0.1, com segredo por abertura) do frontend do Chrome DevTools empacotado, e por onde a página é lida (`web`: a janela do navegador da sessão; `cdp`: o WebView do Android; `agent`: o agente que a rota do Live Reload injeta, caso do iPhone). Sem Live Reload no iPhone, recusa com `INSPECTOR_UNAVAILABLE` e o motivo. `inspector.close` `{ sessionId }` o desliga; parar a sessão também. `inspector.storage` `{ sessionId, kind, action?, database?, table?, sql?, limit?, offset? }` lê o que o app guarda (`kind`: `local`, `session`, `cookies`, `indexeddb`, `sqlite`; nos dois bancos, somente leitura e sobre uma cópia); `inspector.store` `{ sessionId, since?, state?, previous? }` lê as ações e o estado do store (NgRx ou Redux) pelo gancho do Redux DevTools. os canais “inspector.dom” (seletor e CSS calculado) e “inspector.sources” (o depurador da aba Fontes: scripts, código, breakpoints, pausa e passos, avaliação) são só do agente, pelo socket local: a janela mostra os mesmos dados pelo DevTools empacotado e não tem canal para eles.
- `device.capabilities` devolve o que o controle do aparelho consegue agora: `liveTouch` (o aparelho segue o dedo ao vivo por `device.touch`: Android pelo servidor de toque, navegador por CDP; falso no iPhone e quando o servidor de toque não sobe), `state` (`preparing`, `ready`, `failed` quando preparar passa de 60 s, `blocked` por permissão, confiança, cabo ou rede, `notfound` quando o aparelho não está, `busy` quando outro programa o usa), `code` e `reason` quando não está pronto, `action` (`retry` com `failed`, `recheck` com `blocked`, `notfound` e `busy`; os dois se cumprem com `retry: true`), `mode`, `modeCode` quando o iPhone caiu para o iPhone Mirroring e `openOnNetwork` enquanto o agente do iPhone de verdade roda (ele escuta em todas as interfaces do aparelho, com cabo ou sem). A janela só olha: sem controle aberto na sessão a resposta é `{ state: "idle" }`, e olhar nunca abre o agente do iPhone (a primeira chamada do agente abre).
- `session.list` devolve em cada sessão `liveReload` `{ state, code?, action? }` (`CONFIGURED`, `ACTIVE`, `UNAVAILABLE` com o motivo em `code`, `FAILED` com o motivo em `code` e `action: "restart"`), calculado no núcleo; sessão que terminou, está parando ou não conseguiu parar não traz o campo. `appStatus: "OPEN"` diz que o app está aberto no aparelho, e "em execução" de app em aparelho só vale com ele. `devices.watch` `{ on }` liga o evento devices.changed, que também avisa quando um emulador ou Simulador liga ou desliga.
- `device.approve` `{ sessionId?, id, allow }` é o sim ou o não da pessoa a um pedido do agente: apagar dados (desinstalar, limpar dados, restaurar permissões) ou, sem `sessionId`, liberar espaço, excluir sessões, encerrar o programa de uma porta, tirar um projeto, salvar a configuração, compartilhar uma sessão, atualizar o Runner (`op` `cache_prune`, `remove_sessions`, `stop_port`, `remove_project`, `save_contract`, `share_session`, `apply_update`) ou aceitar as licenças do Android SDK. O núcleo avisa a janela com o evento de nome device.confirmation e corpo `{ sessionId?, id, op, app?, device? }` (`op` é `accept_licenses` no pedido das licenças); com `allow: true`, `id` passa a valer uma vez, por dois minutos, como o código `confirm` que o agente repete. O canal não existe no socket do agente: ele não aprova nada sozinho.
- Eventos do núcleo para a janela: o evento “inspector.state” `{ sessionId, state }` (`restarting` quando o app derruba a página que o inspetor lê, `ready` quando ela volta: a janela mostra “O app reiniciou: reconectando.” e abre o inspetor de novo), “logs.appended” `{ sessionId }` (a sessão gravou logs: no máximo um aviso a cada 500 ms por sessão, nenhum enquanto ela está calada; é o que faz a aba Logs e as etapas da sessão lerem de novo, sem relógio de 2 s; um relógio de 30 s só cobre um aviso perdido), device.activity (o que o agente acabou de fazer, com o retângulo ou o ponto tocado, para o realce na imagem), device.confirmation, `agents.access` (o estado de **O que liberar**, enviado pelo processo principal a cada mudança de aparelho enquanto a aba Agentes está visível; `agents.watch { on }` liga e desliga essa vigia) e project.changed `{ repositoryId }`. O project.changed sai quando a pasta de um projeto já consultado troca de branch ou commit (checkout, pull, commit) ou muda o `.mobile-runner.json`, e Nova sessão e Configuração leem o projeto de novo na hora.
- Erros chegam como `{ code, prerequisites, problem?, reason? }`.

## Entradas dos canais

Cada canal aceita só os campos abaixo; campo fora da lista é recusado. Os campos obrigatórios vêm primeiro; os opcionais, depois de "e". `sessionId`, `operationId` e `planDigest` têm formato fixo (identificador ou hash), conferido pelo esquema.

| Canal | Entrada |
| --- | --- |
| `doctor.run`, `prerequisites.catalog`, `catalog.list`, `secrets.status`, `session.list`, `update.check`, `update.apply`, `agents.status`, `agents.access`, `agents.activity`, `copiloto.status`, `copiloto.install`, `copiloto.remove`, `app.relaunch` | Nenhuma. |
| `doctor.install` | `id` (node, jdk, android-sdk, android-emulator, cocoapods, ios-simulator-runtime ou git); e `version`, `action` (start ou cancel), `wait`, `acceptLicenses`, `apiLevel` e `buildTools`. |
| `catalog.add`, `projects.inspect`, `projects.draft` | `path`; e `app` (só em `catalog.add` e `projects.draft`) e `ref` (só em `projects.inspect`). |
| `catalog.remove` | `id`. |
| `contract.read` | `repositoryId`; e `sourceMode` (local ou ref), `ref` e `platformsOnly`. |
| `contract.save` | `repositoryId`, `sourceMode`, `contract` (objeto); e `ref`. Com `sourceMode` ref, `ref` é obrigatório. |
| `session.plan` | `repositoryId`, `stage`, `platform` (web, android ou ios), `variant`; e `sourceMode`, `ref`, `branchSide` (local ou remote), `device`, `androidUser` (work, personal ou número) e `links` (de 1 a 16 itens, cada um com `repositoryId`, `sourceMode` e `ref` quando ref). |
| `session.match` | O mesmo objeto de `session.plan`. |
| `session.start` | `intent` (o mesmo objeto de `session.plan`) e `planDigest`. |
| `session.stop` | `sessionId`; e `alsoStop` (até 16 sessões de provedores ligados que devem parar junto). |
| `session.remove` | `sessionIds` (lista). |
| `session.verify`, `session.rerun`, `session.capture`, `artifact.reveal`, `artifact.screenshot`, `recording.check`, `device.powerOff`, `inspector.open`, `inspector.close`, `inspector.performance` | `sessionId`; em `inspector.performance`, também `gc`. |
| `session.record` | `sessionId` e `action` (`start` ou `stop`): o vídeo da sessão; no navegador, da janela da própria sessão. |
| `session.share` | `sessionId`, `enabled`. |
| `session.relink` | `sessionId`, `repositoryId`; e `source` (`local`, o padrão, ou `published`). Com o projeto parado, `local` o inicia de novo; trocar entre `local` e `published` reinicia só o servidor do app (prazo de 5 min, como `session.rerun`). Canal também do agente (`session_link`). |
| `session.linkable`, `session.options` | `repositoryId`; e `sourceMode`, `ref`. |
| `logs.query` | `sessionId`; e `channel`, `channels`, `severity`, `minSeverity`, `search`, `since`, `until`, `method`, `host`, `statusMin`, `statusMax`, `failed` e `limit`. |
| `session.request` | `sessionId`, `id`. |
| `session.requestSave` | `sessionId`, `id`, `part`. |
| `secrets.set` | `scope`, `key`, `value`. |
| `secrets.reveal` | `scope`, `key`. |
| `secrets.importEnv` | `repositoryId`, `stage`, `sourceMode`, `path`; e `ref`. |
| `secrets.exportEnv` | `repositoryId`, `stage`, `sourceMode`; e `ref`. |
| `settings.get` | Nenhuma; ou `signingTeams` (lista as equipes de assinatura do iPhone). |
| `settings.set` | Um ou mais de: URL do registro npm, caminho do certificado da empresa, lista de hosts remotos permitidos, tamanho máximo do log e equipe de assinatura do iPhone. |
| `cache.estimate`, `cache.prune` | `groups` (lista). Em `cache.prune`, só os grupos removíveis; em `cache.estimate`, também os informativos. |
| `files.pick` | Nenhuma; ou `kind` (file ou directory) e `extensions`. |
| `files.reveal` | `path`. |
| `process.stopPortOwner` | `port` e `pid`. |
| `git.branches` | `repositoryId`; e `find` (início de um SHA) e `resolve` (uma referência). |
| `devices.list`, `devices.models` | `platform` (android ou ios). |
| `devices.create` | `platform`, `model`, `system` (ids de `devices.models`). |
| `devices.delete` | `platform`, `device`. |
| `device.openOutside` | `sessionId`; e `restart` (verdadeiro aceita reiniciar o emulador com janela). |
| `devices.watch`, `agents.watch` | `on` (verdadeiro ou falso). |
| `device.view` | `platform`, `device`, `action` (screenshot). |
| `device.stream` | `sessionId`, `action` (start ou stop). |
| `device.act` | `sessionId`, `action`; e os campos de cada gesto: `ref`, `at`, `obs`, `text`, `direction`, `amount`, `to`, `key`, `url`, `durationMs`, `until`, `maxScrolls`, `confirm` e `check`. |
| `device.capabilities` | `sessionId`; e `open` e `retry`. |
| `device.touch` | `sessionId`, `phase` (down, move, up ou cancel), `x`, `y`. |
| `device.approve` | `id`, `allow`; e `sessionId`. |
| `inspector.pick` | `sessionId`, `action` (hover, select ou stop); e `x` e `y`. |
| `device.location` | `sessionId`. |
| `inspector.pause` | `sessionId`, `paused`. |
| `session.page` | `sessionId`. |
| `session.navigate` | `sessionId`, `action` (back, forward, reload ou go); e `url`. |
| `device.viewport` | `sessionId`; e `reset`, `window` (maximize ou restore) e `params`. |
| `device.operate` | `sessionId`, `kind`, `op`; e `params` e `confirm`. |
| `inspector.storage` | `sessionId`, `kind` (local, session, cookies, indexeddb ou sqlite); e `action`, `database`, `table`, `sql`, `limit` e `offset`. |
| `inspector.store` | `sessionId`; e `since`, `state` e `previous`. |
| `install.check` | `path`, `device`. |
| `install.match` | O mesmo que `install.run`. |
| `install.run` | Ou `intent` (Branch, sem `path` nem `device`), ou `path` e `device` (arquivo); e `androidUser`. |
| `install.list` | Nenhuma; ou `operationId`. |
| `install.cancel` | `operationId`. |
| `install.remove` | `operationIds` (1 a 100). |
| `update.prepare` | `version`. |
| `agents.connect`, `agents.disconnect` | `agent` (só `claude`). |
| `agents.grant` | `id` (só `developer-tools`). |

`recording.append` não usa esquema de campos: recebe um trecho do vídeo, com `sessionId`, `id` (da gravação), `extension` (mp4, webm, png ou txt: o mesmo caminho salva gravação, captura e logs), `name` (opcional: o começo do nome do arquivo, antes da data) e `bytes` (de 1 byte até 16 MiB), e recusa qualquer outro campo. `recording.save` fecha o arquivo com `sessionId`, `id`, `extension` e `name`, e devolve `name`, `folder` e `file`; o botão **Mostrar na pasta** abre o arquivo por `files.reveal`.

## Logs: filtros

`logs.query` aceita `channels` (ou `channel`; a origem `activity` é a atividade do agente), `severity` (exato), `minSeverity`, `search` (sobre código e mensagem), `since` e `until` (horário ISO ou id de evento; `since` exclui, `until` inclui) e `limit`. Os filtros de requisição `method`, `host` (contém), `statusMin`, `statusMax` e `failed` leem o `detail` do evento `http` (`method`, `host`, `status`, `failed`, `size`, gravados onde a requisição é observada) e deixam de fora o que não é requisição. O evento `runner` com código `APP_NAVIGATED` marca cada página que o app carregou, recarga incluída. A janela e o agente usam o mesmo filtro (`src/application/log-query.mjs`).

## Arquivo do projeto

| Canal | Pedido | Resposta |
| --- | --- | --- |
| `contract.read` | `{ repositoryId, sourceMode?: "local" \| "ref", ref? }`: a versão, como em `session.options`. | `{ repositoryId, file, version: { mode, ref?, branch, sha }, folderBranch, editable, present, contract, invalid?, scripts, availability?, draft? }`. `contract` é o arquivo lido (ou `null`). `invalid` traz `{ field, line, problem, fix, message }` quando o arquivo não passa no parser. `scripts` são os nomes dos scripts do package.json da versão. `availability[variante][ambiente][plataforma]` é `{ available, reason? }`. `editable` é verdadeiro só quando a versão é a branch em que a pasta está. `draft` (`{ contract, notes, file }`) vem quando não há arquivo e a versão é editável. |
| `contract.save` | `{ repositoryId, sourceMode: "local" \| "ref", ref?, contract }`: o objeto do contrato. | `{ saved: true, file, branch, missingScripts }`. Grava `.mobile-runner.json` na pasta do projeto, formatado e de uma vez, validado pelo mesmo parser do plano; só quando a versão é a branch da pasta (`PROJECT_CONTRACT_NOT_EDITABLE` nos outros casos). Nada mais é tocado. |

`session.options` também devolve `contract` (`names`, `availability`, `provides`, `requires`) quando a versão tem o arquivo, e `session.linkable` lista só as sessões que o `requires` do app aceita, com `label` (o nome) e `input` (a variável), a branch e as alterações da pasta de cada projeto (`current`) e as sessões vivas dele com a versão de cada uma (`running`). `links` leva `{ repositoryId, sourceMode: 'local' | 'ref', ref? }`: a pasta do projeto ou uma branch ou tag dele.

A existência de um canal indica que a interface pode solicitá-lo; não comprova funcionamento em todas as plataformas. O servidor de casos de uso está em `src/server.mjs`. Indicadores internos emitidos pelo processo principal chegam ao renderer pelo evento `runner:event` e não são canais públicos.

Os canais do agente (MCP) estão em [MCP e canais do agente](mcp.md).

Para chamar o core pelo terminal, use a [CLI](cli.md); para saber como conferir cada capacidade, leia o [status](../operacao/status.md).
