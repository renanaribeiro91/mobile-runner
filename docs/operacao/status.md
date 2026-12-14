# Estado do produto

O que o Runner faz, em cada plataforma, e a prova de cada célula. Uma capacidade só vale no sistema em que foi executada: teste isolado, fixture e build não aprovam um fluxo.

## Como ler

Cada célula é uma de três coisas:

- `real (data, evidência)`: executado numa máquina ou aparelho de verdade, na data dita.
- `teste (arquivo)`: coberto por teste automático; `tests/unit` roda com `node --test <arquivo>`, `tests/ui` com `npx playwright test <arquivo>`, `tests/integration` com `node scripts/run-tests.mjs --serial <arquivo>`.
- `owner valida`: sem execução registrada; quem usa o aparelho ou o sistema confere.

`—` é uma capacidade que não existe nessa plataforma. Plataformas do aparelho: Navegador, Android (emulador e físico) e iPhone (Simulador e físico). Sistemas do computador: macOS, Windows e Linux.

## Matriz

| Capacidade | Navegador | Android emulador | Android físico | Simulador | iPhone físico | macOS | Windows | Linux |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Diagnóstico e instalação de pré-requisitos | — | — | — | — | — | real (instalação exercitada, sem data registrada) | teste (tests/unit/cross-platform.test.mjs) | teste (tests/unit/cross-platform.test.mjs) |
| Operações longas sem prazo total curto: passo do projeto (30 min de silêncio), build nativo (45), servidor do projeto (10), build do WebDriverAgent (20), bundler do CocoaPods (15), downloads e cópia git (5), boot do emulador (4 min parado numa etapa, com a etapa na mensagem) e do Simulador; teto total de 60 min ao lado de cada prazo de silêncio; compilação do espelhamento em 3 min | teste (tests/integration/mfe-adapter.test.mjs) | teste (tests/unit/ensure-target-sdk.test.mjs) | teste (tests/unit/native-output-load.test.mjs) | teste (tests/unit/wda-manager.test.mjs) | teste (tests/unit/wda-manager.test.mjs) | teste (tests/unit/run-idle.test.mjs) | owner valida | owner valida |
| Logs lidos por aviso do núcleo (`logs.appended`, também para sessão iniciada pelo CLI, por `fs.watch`), sem leitura a cada 2 s; buscas do DevTools, do inspetor, do app aberto e do Simulador recuam até 2x o ritmo base | teste (tests/ui/logs-hidden-poll.spec.mjs) | teste (tests/unit/android-webview.test.mjs) | teste (tests/unit/log-watch.test.mjs) | teste (tests/unit/ios-inspector.test.mjs) | teste (tests/unit/app-monitor.test.mjs) | teste (tests/unit/log-watch.test.mjs) | owner valida | owner valida |
| Android SDK, Java e emulador do zero: um só SDK e um só Java para detectar, construir e instalar; licenças respondidas ao aparecer; limite de inatividade, com teto total de 60 min; aceleração conferida antes do aparelho virtual (lógica; execução em máquina limpa: owner valida) | — | teste (tests/unit/toolchain-install.test.mjs) | — | — | — | teste (tests/unit/toolchain-install.test.mjs) | teste (tests/unit/toolchain-install.test.mjs) | teste (tests/unit/toolchain-install.test.mjs) |
| Download do SDK atrás de CA da empresa (truststore do Java) e de proxy que não responde (lógica; rede real da empresa: owner valida) | — | teste (tests/unit/java-truststore.test.mjs) | — | — | — | teste (tests/unit/java-truststore.test.mjs) | teste (tests/unit/java-truststore.test.mjs) | teste (tests/unit/java-truststore.test.mjs) |
| Descompactar o Android SDK no Linux com unzip, com as mesmas proteções (lógica; Linux real: owner valida) | — | — | — | — | — | — | — | teste (tests/unit/safe-extract-zip.test.mjs) |
| Xcode de verdade: instalado, selecionado e com termos aceitos, dito igual no plano, nos Ajustes e no instalador do simulador | — | — | — | teste (tests/unit/xcode-probe.test.mjs) | — | teste (tests/unit/xcode-probe.test.mjs) | — | — |
| Ferramentas instaladas com o app aberto são achadas ao verificar de novo (pastas padrão e PATH do registro no Windows; lógica, execução no Windows: owner valida) | — | — | — | — | — | — | teste (tests/unit/windows-tool-dirs.test.mjs) | — |
| Instalar no SDK do Android Studio (outro disco, troca do cmdline-tools sem apagar o que já há, recusa clara sem permissão de escrita; lógica, SDK real da pessoa: owner valida) | — | teste (tests/unit/toolchain-install.test.mjs) | — | — | — | teste (tests/unit/toolchain-install.test.mjs) | teste (tests/unit/toolchain-install.test.mjs) | teste (tests/unit/toolchain-install.test.mjs) |
| Java lento para responder: aviso com "Verificar de novo", sem oferecer instalar, e o plano segue conferindo aparelhos e imagens (lógica; máquina com antivírus lento: owner valida) | — | teste (tests/unit/plan-session.test.mjs) | — | — | — | teste (tests/unit/plan-session.test.mjs) | teste (tests/unit/plan-session.test.mjs) | teste (tests/unit/plan-session.test.mjs) |
| Cadastrar projeto e ler o `.mobile-runner.json` | teste (tests/unit/catalog-v5.test.mjs) | — | — | — | — | teste (tests/unit/catalog-v5.test.mjs) | owner valida | owner valida |
| Verificação do projeto (Download das dependências (npm), disco, porta, variáveis) e tempo real ao voltar a rede | teste (tests/unit/plan-session.test.mjs) | teste (tests/unit/plan-session.test.mjs) | teste (tests/unit/plan-session.test.mjs) | teste (tests/unit/plan-session.test.mjs) | teste (tests/unit/plan-session.test.mjs) | teste (tests/ui/requirements-verification.spec.mjs) | teste (tests/unit/cross-platform.test.mjs) | teste (tests/unit/cross-platform.test.mjs) |
| Sessão: plano, início, logs, parar | real (2026-12-08, projeto real: tela de login do app, parar em STOPPED) | real (2026-12-07, emulador Android 14 arm64, Android 14) | owner valida | real (2026-12-08, Simulador iPhone-dev, iOS 26.5) | owner valida | real (2026-12-08, Simulador iPhone-dev, iOS 26.5) | teste (tests/unit/cross-platform.test.mjs) | teste (tests/unit/cross-platform.test.mjs) |
| Live Reload com estado calculado no núcleo | teste (tests/unit/live-reload.test.mjs) | real (2026-12-07, emulador Android 14 arm64, Android 14) | owner valida | real (2026-12-08, Simulador iPhone-dev, iOS 26.5) | owner valida | real (2026-12-08, Simulador iPhone-dev, iOS 26.5) | owner valida | owner valida |
| App de Branch independente do Runner, com observador inerte | — | real (2026-12-07, emulador Android 14 arm64: app de Branch aberto com o Runner fechado por 60 s) | owner valida | teste (tests/unit/branch-observer.test.mjs) | owner valida | teste (tests/unit/branch-observer.test.mjs) | owner valida | owner valida |
| Instalar sem sessão (Branch ou .apk, .ipa, .app), um aparelho por vez | — | teste (tests/unit/install-app.test.mjs) | teste (tests/ui/install.spec.mjs) | teste (tests/unit/install-app.test.mjs) | owner valida | teste (tests/unit/install-app.test.mjs) | owner valida | owner valida |
| Sessão idêntica já em andamento é reaproveitada: mesmo código (até o commit), ambiente, variante, plataforma, aparelho (pelo id; Automático nunca é o físico) e perfil do Android; Iniciar, Iniciar de novo e o MCP abrem a que existe com o aviso, e dois inícios juntos abrem uma só (lógica com aparelhos de teste; sessão real em aparelho: owner valida) | teste (tests/integration/session-server.test.mjs) | teste (tests/unit/plan-session.test.mjs) | owner valida | teste (tests/unit/plan-session.test.mjs) | owner valida | teste (tests/unit/plan-session.test.mjs) | owner valida | owner valida |
| Instalações na lista de Sessões, ordenadas com as sessões, com a tag Instalação, seleção e Excluir; o detalhe da instalação tem só Logs e Sobre, com Cancelar, Tentar de novo e Excluir, e a Nova sessão abre a instalação iniciada (a janela, nunca o MCP nem o Tentar de novo) (lógica e janela de teste; instalação real em aparelho: owner valida) | — | teste (tests/ui/install.spec.mjs) | owner valida | teste (tests/ui/install.spec.mjs) | owner valida | teste (tests/ui/install.spec.mjs) | owner valida | owner valida |
| Ver a tela ao vivo no Runner, com toque, arrasto e teclas | teste (tests/ui/device-input.spec.mjs) | teste (tests/ui/device-input.spec.mjs) | owner valida | real (2026-12-08, Simulador iPhone-dev, iOS 26.5) | owner valida | real (2026-12-08, Simulador iPhone-dev, iOS 26.5) | owner valida | owner valida |
| Ver tela sem sessão | — | teste (tests/unit/device-view.test.mjs) | teste (tests/unit/device-view.test.mjs) | teste (tests/unit/simulator-view.test.mjs) | teste (tests/unit/device-view.test.mjs) | teste (tests/ui/view-screen.spec.mjs) | owner valida | owner valida |
| Capturar e Gravar (junto da tela do aparelho) | — | teste (tests/ui/sessions-layout.spec.mjs) | owner valida | teste (tests/ui/sessions-layout.spec.mjs) | owner valida | teste (tests/ui/sessions-layout.spec.mjs) | owner valida | owner valida |
| Tela da sessão: cabeçalho, aparelho e abas, sem rolagem horizontal em 1440, 820 e 420 px | teste (tests/ui/sessions-layout.spec.mjs) | teste (tests/ui/sessions-layout.spec.mjs) | teste (tests/ui/sessions-layout.spec.mjs) | teste (tests/ui/sessions-layout.spec.mjs) | teste (tests/ui/sessions-layout.spec.mjs) | teste (tests/ui/sessions-layout.spec.mjs) | owner valida | owner valida |
| Logs: 5.000 eventos, 1ª linha em menos de 300 ms, rolagem sem tarefa longa | teste (tests/ui/logs-5k.spec.mjs) | teste (tests/ui/logs-5k.spec.mjs) | teste (tests/ui/logs-5k.spec.mjs) | teste (tests/ui/logs-5k.spec.mjs) | teste (tests/ui/logs-5k.spec.mjs) | teste (tests/ui/logs-open-perf.spec.mjs) | owner valida | owner valida |
| Rede e console do app nos Logs (servidor, tamanho, sem máscara) | teste (tests/ui/logs-real-core.spec.mjs) | teste (tests/ui/logs-real-core.spec.mjs) | owner valida | real (2026-12-08, Simulador: Auth 200 e chamadas do app com status e tempo) | owner valida | teste (tests/ui/logs-real-core.spec.mjs) | owner valida | owner valida |
| Inspetor: Elementos, Armazenamento, Store (estado por aba, teto por mensagem) | teste (tests/ui/inspector.spec.mjs) | teste (tests/unit/inspector-link.test.mjs) | owner valida | real (2026-12-08, Simulador: Inspecionar aberto 60 s, sem diálogo de desconexão) | owner valida | teste (tests/ui/inspector-states.spec.mjs) | owner valida | owner valida |
| Desempenho (memória, nós do DOM, listeners, tempo em scripts e layout) | teste (tests/ui/inspector-states.spec.mjs) | teste (tests/ui/inspector-states.spec.mjs) | owner valida | teste (tests/ui/inspector-states.spec.mjs) | owner valida | teste (tests/ui/inspector-states.spec.mjs) | owner valida | owner valida |
| Abas da sessão: Logs ocultos não leem nem desenham; ao voltar, as linhas seguem inteiras | teste (tests/ui/logs-hidden-poll.spec.mjs) | teste (tests/ui/logs-hidden-poll.spec.mjs) | owner valida | teste (tests/ui/logs-hidden-poll.spec.mjs) | owner valida | teste (tests/ui/logs-hidden-poll.spec.mjs) | owner valida | owner valida |
| Barra do app: Voltar, Avançar, Recarregar e o endereço que acompanha o app | teste (tests/ui/navigation-bar.spec.mjs) | teste (tests/ui/navigation-bar.spec.mjs) | owner valida | teste (tests/ui/navigation-bar.spec.mjs) | owner valida | teste (tests/ui/navigation-bar.spec.mjs) | owner valida | owner valida |
| Uma janela de navegador por sessão e Janela inteira | teste (tests/unit/session-windows.test.mjs) | — | — | — | — | teste (tests/unit/session-windows.test.mjs) | owner valida | owner valida |
| Ambiente do aparelho (rede, local, permissões, aparência, dados do app) | teste (tests/ui/web-ops.spec.mjs) | teste (tests/ui/environment-panel.spec.mjs) | owner valida | teste (tests/unit/ops-simctl.test.mjs) | teste (tests/unit/ops-devicectl.test.mjs) | teste (tests/ui/environment-panel.spec.mjs) | owner valida | owner valida |
| Controle do aparelho com prazo e recuperação (preparando, falhou, bloqueado, ocupado) | teste (tests/unit/control-state.test.mjs) | teste (tests/unit/control-state.test.mjs) | teste (tests/unit/control-state.test.mjs) | real (2026-12-08, WDA: 3 sessões seguidas, nenhum processo sobrou) | owner valida | teste (tests/ui/agent-control.spec.mjs) | owner valida | owner valida |
| Claude (MCP) faz o ciclo: confere, instala, roda, age, lê erros e rede | teste (tests/unit/mcp.test.mjs) | teste (tests/unit/mcp.test.mjs) | owner valida | real (2026-12-08, login do Keychain digitado pelo MCP) | owner valida | teste (tests/integration/agent-loop-core.test.mjs) | owner valida | owner valida |
| Parada e exclusão com processos verificados | teste (tests/unit/process-truth.test.mjs) | teste (tests/unit/process-truth.test.mjs) | teste (tests/unit/process-truth.test.mjs) | teste (tests/unit/process-truth.test.mjs) | teste (tests/unit/process-truth.test.mjs) | teste (tests/ui/sessions.spec.mjs) | teste (tests/unit/process-truth.test.mjs) | teste (tests/unit/process-truth.test.mjs) |
| Liberar espaço e limpeza automática (cópias, apps antigos, sobras de atualização, cópias do Live Reload de projetos removidos sem alterações e pastas temporárias esquecidas) | — | — | — | — | — | teste (tests/unit/cache-prune.test.mjs) | teste (tests/unit/cache-prune.test.mjs) | teste (tests/unit/cache-prune.test.mjs) |
| Build iOS do zero, servidor web em série | — | — | — | real (2026-12-08, Simulador sem app guardado: 588 s até o app aberto; com app guardado 85 s) | owner valida | real (2026-12-08, mesma execução do Simulador) | — | — |
| Atualização do aplicativo sem volta de versão (a anterior é apagada ao concluir) | — | — | — | — | — | teste (tests/unit/updates.test.mjs) | owner valida | owner valida |
| Pacote instalado (`npm run dist`): paridade, primeira tela, smoke | — | — | — | — | — | real (2026-12-08, arm64, assinatura local, sem notarização) | owner valida | owner valida |
| Compilação nativa recusa começar com menos de 3 GB livres | — | teste (tests/unit/native-build.test.mjs) | teste (tests/unit/native-build.test.mjs) | teste (tests/unit/native-build.test.mjs) | teste (tests/unit/native-build.test.mjs) | teste (tests/unit/native-build.test.mjs) | owner valida | owner valida |

## Verificações de código

| O que | Comando |
| --- | --- |
| Tipos | `npm run typecheck` |
| Lint | `rtk proxy npm run lint` |
| Unidade e integração | `npm test` |
| Interface | `npm run test:ui` |
| Ações da janela e do MCP com teste | `node scripts/action-coverage.mjs --strict` |
| Pacote instalado | `scripts/smoke-installed.mjs` sobre o pacote de `npm run dist` |

## Fora de cobertura

- Instalador assinado e notarizado, Windows, Linux e macOS Intel: sem execução.
- iPhone físico: assinatura, instalação e controle do agente no aparelho (por cabo ou só por Wi-Fi) e o iPhone Mirroring real não foram rodados; aparelhos sob MDM dependem do aparelho.
- Android físico: exige o aparelho para a prova ponta a ponta.
- Máquina limpa: o primeiro uso é conferido pela CLI com pasta de dados vazia.
