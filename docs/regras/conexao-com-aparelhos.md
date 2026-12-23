# Regra: conexão com aparelhos

Inviolável. Navegador, Android, iPhone, Simulador e Espelhamento funcionam com a VPN ligada ou desligada. Aparelho físico funciona por cabo e por Wi-Fi.

**Pense em aparelho, nunca em uma plataforma só.** Toda correção responde o que acontece no navegador, no Android, no iPhone, no emulador e no Simulador. O comportamento comum fica numa regra só; só o jeito de chegar a cada aparelho muda, e mora na pasta dele (`android/`, `ios/`, `web/`).

1. **Um dono por caminho.** Quem alcança o iPhone é `src/contexts/devices/infrastructure/ios/iphone-path.mjs`; por onde o app chega ao computador é `src/contexts/device-route/`. Nenhuma tela, sessão ou agente escolhe caminho por conta própria.
2. **Nenhum caminho é o único.** Cabo, túnel do sistema e rede local são tentados, e o endereço é relido a cada falha: ele muda quando a conexão volta.
   Como a tela do iPhone é vista mora em `src/contexts/devices/domain/iphone-view.mjs`, para a sessão e o Espelhamento.
3. **A conexão diz por onde sai.** Com VPN, o sistema só acha a rota do aparelho quando a conexão parte do endereço do Mac naquela rede. Isso mora em `src/contexts/devices/infrastructure/device-network.mjs`, para o Wi-Fi e para o túnel.
4. **Recupera sozinho.** Conexão que cai volta sem clique, em toda plataforma, antes, durante e depois de instalar. Queda de cabo, Wi-Fi ou VPN nunca encerra uma sessão: ela espera o aparelho e continua (`src/contexts/sessions/application/run/device-away.mjs`), muda de caminho (`device-routes.mjs`) e tenta enquanto estiver aberta. A espera entre as tentativas e o texto do que houve moram em `src/contexts/devices/domain/picture-retries.mjs`. "Tentar de novo" sempre olha o aparelho outra vez, nunca repete uma resposta guardada.
5. **Erro só quando é verdade.** "Não encontrado" só aparece quando o sistema também não enxerga o aparelho. Enquanto ele está visível, a tela diz que está conectando.
6. **A mensagem ensina os dois jeitos.** Texto sobre conexão fala de cabo e de Wi-Fi.
7. **O automatizador é assunto do Runner, nunca da pessoa.** Não há botão, escolha nem aviso para abri-lo: o Runner o abre quando a tela, o toque ou a rede precisam dele, e tem outro caminho quando ele não abre.
   A chave **Agente pode tocar e digitar** fala só do agente. Tela, clique, teclado, print e Espelhamento da pessoa nunca dependem dela.
8. **Bloqueio vira aviso com saída.** Tela bloqueada, permissão pendente ou aparelho fora diz o que fazer e segue sozinho quando se resolve. Erro que encerra só quando não há mais o que tentar. A espera de aparelho bloqueado mora em `src/contexts/devices/infrastructure/device-lock.mjs`.
9. **Prova com a VPN ligada** e com a rede local bloqueada, num aparelho de verdade. Sem VPN, o defeito não aparece.

O que a pessoa precisa saber está no guia [Rede e VPN](../guias/rede-e-vpn.md).
