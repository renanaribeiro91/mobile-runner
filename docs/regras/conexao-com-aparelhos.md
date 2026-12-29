# Regra: conexão com aparelhos

Inviolável. Navegador, Android, iPhone, Simulador e Espelhamento funcionam com a VPN ligada ou desligada. Aparelho físico funciona por cabo e por Wi-Fi.

**Pense em aparelho, nunca em uma plataforma só.** Toda correção responde o que acontece no navegador, no Android, no iPhone, no emulador e no Simulador. O comportamento comum fica numa regra só; só o jeito de chegar a cada aparelho muda, e mora na pasta dele (`android/`, `ios/`, `web/`).

1. **Um dono por caminho.** Quem alcança o iPhone é `src/contexts/devices/infrastructure/ios/device/socket/iphone-path.mjs`; por onde o app chega ao computador é `src/contexts/device-route/`. Nenhuma tela, sessão ou agente escolhe caminho por conta própria.
2. **Nenhum caminho é o único.** Cabo, túnel do sistema e rede local são tentados, e o endereço é relido a cada falha: ele muda quando a conexão volta.
   Como a tela do iPhone é vista mora em `src/contexts/devices/domain/identity/iphone/iphone-view.mjs`, para a sessão e o Espelhamento.
3. **A conexão diz por onde sai.** Com VPN, o sistema só acha a rota do aparelho quando a conexão parte do endereço do Mac naquela rede. Isso mora em `src/contexts/devices/infrastructure/connection/network/device-network.mjs`, para o Wi-Fi e para o túnel.
4. **Recupera sozinho.** Conexão que cai volta sem clique, em toda plataforma, antes, durante e depois de instalar. Queda de cabo, Wi-Fi ou VPN nunca encerra uma sessão: ela espera o aparelho e continua (`src/contexts/sessions/application/run/device/device-away.mjs`), muda de caminho (`device-routes.mjs`) e tenta enquanto estiver aberta. A espera entre as tentativas e o texto do que houve moram em `src/contexts/devices/domain/screen/picture/picture-retries.mjs`. "Tentar de novo" sempre olha o aparelho outra vez, nunca repete uma resposta guardada.
5. **Erro só quando é verdade.** "Não encontrado" só aparece quando o sistema também não enxerga o aparelho. Enquanto ele está visível, a tela diz que está conectando.
6. **A mensagem ensina os dois jeitos.** Texto sobre conexão fala de cabo e de Wi-Fi.
7. **O automatizador só abre com a chave do agente ligada**, a geral ou a da sessão. É um app que o Runner abre no iPhone e no Simulador; navegador e Android não têm nenhum.
   - **Para que serve:** deixa o agente tocar no iPhone, porque o iOS não aceita toque de fora sem ele. Quando já está aberto numa sessão, o Runner também o aproveita para o toque da pessoa e, como última saída, a rede do app.
   - **Nada mais o abre:** nem o toque da pessoa, nem a tela, nem a rede. A trava mora num lugar só, `allowed` em `wda-manager.mjs`.
   - **Tudo funciona com ou sem ele:** ver a tela, espelhar, rodar, instalar, console, rede e Live Reload têm outro caminho. No iOS 27 ou mais novo, a tela vem do serviço de tela do próprio iPhone, com cabo ou sem. Nos mais antigos, no cabo vem direto pelo macOS e, no Wi-Fi, ao vivo pelo Espelhar Tela do próprio iPhone; até a pessoa escolher o Runner lá, a tela espera e mostra os passos, sem botão de espelhar nem imagem lenta no lugar. Nada é instalado.
   - **A pessoa toca sem ele e sem esperar:** no Simulador, direto nele; no iPhone, pela página do app (`src/entrypoints/core/sessions/control/channel/person-hand.mjs`). Aviso do sistema e outro app, a pessoa toca no próprio iPhone.
   - **A pessoa não cuida dele:** não há botão nem aviso para abri-lo. Fechá-lo no iPhone não é erro: o Runner o reabre quando o agente precisar.
   - **A chave Agente pode tocar e digitar** é a permissão do agente, igual em toda plataforma. Tela, clique, teclado, print e Espelhamento da pessoa nunca dependem dela.
8. **Bloqueio vira aviso com saída.** O que a pessoa libera no celular na primeira vez tem um texto só, `ui/src/features/phone-setup/`, em toda tela que escolhe aparelho. Tela bloqueada, permissão pendente ou aparelho fora diz o que fazer e segue sozinho quando se resolve. Erro que encerra só quando não há mais o que tentar. A espera de aparelho bloqueado mora em `src/contexts/devices/infrastructure/connection/lock/device-lock.mjs`.
9. **No Mac, só o sistema abre o Runner.** Um Runner aberto por outro não ouve a rede local, mesmo com a permissão ligada e sem erro, e nunca acha o Android no Wi-Fi. Toda reabertura passa por `electron/app/reopen-app.mjs`, que também corrige sozinha uma abertura errada.
10. **Prova com a VPN ligada** e com a rede local bloqueada, num aparelho de verdade. Sem VPN, o defeito não aparece. Procura na rede se prova no app empacotado e reaberto por ele mesmo, como depois de uma atualização: pelo terminal, ela sempre funciona.

O que a pessoa precisa saber está no guia [Rede e VPN](../guias/rodar/rede-e-vpn.md).
