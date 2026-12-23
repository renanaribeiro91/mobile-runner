# Regra: conexão com aparelhos

Inviolável. Navegador, Android, iPhone, Simulador e Espelhamento funcionam com a VPN ligada ou desligada. Aparelho físico funciona por cabo e por Wi-Fi.

**Pense em aparelho, nunca em uma plataforma só.** Toda correção responde o que acontece no navegador, no Android, no iPhone, no emulador e no Simulador. O comportamento comum fica numa regra só; só o jeito de chegar a cada aparelho muda, e mora na pasta dele (`android/`, `ios/`, `web/`).

1. **Um dono por caminho.** Quem alcança o iPhone é `src/contexts/devices/infrastructure/ios/iphone-path.mjs`; por onde o app chega ao computador é `src/contexts/device-route/`. Nenhuma tela, sessão ou agente escolhe caminho por conta própria.
2. **Nenhum caminho é o único.** Cabo, túnel do sistema e rede local são tentados, e o endereço é relido a cada falha: ele muda quando a conexão volta.
3. **A conexão diz por onde sai.** Com VPN, o sistema só acha a rota do aparelho quando a conexão parte do endereço do Mac naquela rede. Isso mora em `src/contexts/devices/infrastructure/device-network.mjs`, para o Wi-Fi e para o túnel.
4. **Recupera sozinho.** Conexão que cai volta sem clique. "Tentar de novo" sempre olha o aparelho outra vez, nunca repete uma resposta guardada.
5. **Erro só quando é verdade.** "Não encontrado" só aparece quando o sistema também não enxerga o aparelho. Enquanto ele está visível, a tela diz que está conectando.
6. **A mensagem ensina os dois jeitos.** Texto sobre conexão fala de cabo e de Wi-Fi.
7. **Prova com a VPN ligada** e com a rede local bloqueada, num aparelho de verdade. Sem VPN, o defeito não aparece.

O que a pessoa precisa saber está no guia [Rede e VPN](../guias/rede-e-vpn.md).
