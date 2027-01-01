# Rede e VPN

## Para que serve

A VPN é uma conexão segura que liga o seu computador à rede da empresa. Algumas etapas do Runner só funcionam com ela, e outras nunca precisam. O caminho entre o aparelho e o computador funciona com a VPN ligada ou desligada.

Este guia diz quais são e o que o Runner faz sozinho. Uma das etapas é **Download das dependências (npm)**: o registro npm de onde o projeto baixa as dependências. Se o registro é público, o Runner só pede internet; se fica numa rede privada, pede a conexão a ela (VPN). A linha mostra o endereço desse registro, lido do `.npmrc` do projeto ou do seu `~/.npmrc`. Você não precisa ligar e desligar a VPN a cada sessão.

Três palavras aparecem aqui:

- Rede local é a Wi-Fi ou o cabo de rede em que o seu computador e o seu celular se enxergam.
- **Endereço** é o número que diz onde cada aparelho está nela.
- **IPv4** e **IPv6** são dois formatos de endereço: o IPv4 parece `192.168.0.12`, e o IPv6, mais novo, tem letras e dois-pontos, como `2804:14d:1::5`.

## Antes de começar

Saiba onde a sessão vai rodar: no navegador, num aparelho virtual (emulador ou simulador) ou num aparelho de verdade. A resposta decide quanto a rede importa.

- Num aparelho de verdade, saiba também se você escolheu **Desenvolver** (Live Reload) ou **Testar uma branch**.
- Só o Live Reload precisa que o aparelho alcance o computador ([Live Reload e Branch](live-reload.md)).

### Resposta rápida: preciso da VPN?

| Eu quero | Preciso da VPN? |
| --- | --- |
| Rodar no navegador, com as dependências já baixadas | Não |
| Rodar pela primeira vez, com o registro npm numa rede privada | Sim, só para baixar as dependências |
| Testar uma branch, com o Git numa rede privada | Sim para buscar a versão nova; sem ela, o Runner avisa qual versão já baixada vai rodar (commit, data e hora) e roda essa; se a branch nunca foi baixada, bloqueia e pede a VPN |
| Rodar no emulador ou no Android por cabo | Não, para o caminho até o computador |
| Rodar no celular por Wi-Fi com Live Reload ou Testar uma branch | Não, para o caminho até o computador (seção 3) |
| O app chamar APIs internas no celular de verdade | O celular precisa estar numa rede que alcance o ambiente |

## Passos

### 1. Conferir o que depende da rede da empresa

1. Abra **Nova sessão**, escolha o projeto e leia a lista **Verificações**. Resultado esperado: cada etapa que depende da rede da empresa diz se está acessível agora.
2. Compare com a tabela. Resultado esperado: você sabe se precisa da VPN nessa execução.

| Etapa | Precisa da rede da empresa? |
| --- | --- |
| Buscar a versão remota do código, em **Testar uma branch** | Sim. Sem acesso, o Runner usa a cópia local e avisa. |
| Baixar dependências | Só quando as dependências desta versão ainda não foram baixadas. |
| Node e ferramentas do projeto | Não, quando já estão instaladas. |
| Navegador, emulador e simulador | Não. Eles falam com o computador pelo próprio computador. |
| Aparelho de verdade acessando o computador (Live Reload) | Não. Funciona com a VPN ligada ou desligada (seção 3). |
| Chamadas do app às APIs do ambiente | No navegador e nos aparelhos virtuais, saem pela rede do computador. No aparelho de verdade, saem pela rede do próprio aparelho. |

### 2. Seguir sem acesso ao Git ou ao registro npm

O Git guarda as versões do código, e o registro npm entrega as dependências.

1. Se a verificação avisar que não foi possível atualizar a branch do servidor, leia qual versão vai rodar (commit, data e hora) e inicie assim mesmo, se ela serve. Resultado esperado: o Runner usa a última versão baixada da branch, sem bloquear. Se a branch nunca foi baixada, a verificação bloqueia com “Não foi possível buscar esta versão no servidor do repositório.”; confira a internet e, se o repositório só abre na rede da empresa, a VPN, e clique em **Verificar**. Se o aviso disser que o servidor recusou o acesso, o problema é o login ou a permissão do Git deste computador, não a rede.
2. Se as dependências desta versão já foram baixadas, o item **Download das dependências (npm)** diz que elas já estão baixadas e que o Runner não precisa acessar o registro para rodar. Resultado esperado: a sessão roda sem baixar nada. Sem as dependências baixadas, o item bloqueia e diz que o registro não está acessível: ligue a VPN ou confira a rede.

### 3. Rodar num aparelho de verdade com Live Reload

No Live Reload, o app dentro do aparelho busca as telas num servidor que roda no seu computador. Para isso o aparelho precisa de um endereço que leve até o computador. O Runner escolhe o caminho olhando o tipo de aparelho.

| Aparelho | Caminho até o computador | Depende da rede? |
| --- | --- | --- |
| Android (emulador, cabo USB ou depuração sem fio) | O canal do `adb` leva a porta do aparelho até o computador (`adb reverse`) | Não |
<!--mac-->
| Simulador do iPhone | O simulador roda dentro do computador e usa o endereço local `127.0.0.1` | Não |
| iPhone de verdade | O endereço do computador na rede local: IPv4 ou, quando a VPN toma essa rota, IPv6 da mesma conexão. O Runner confere qual chega e usa esse | Sim, da rede local |
| iPhone de verdade, quando a rede local não chega ao computador ou o app não apareceu por ela | Com **Agente pode tocar e digitar** ligado, o túnel do automatizador: o app chama o `127.0.0.1` do próprio iPhone e o Runner entrega o pedido por uma conexão que o computador abriu, por cabo ou Wi-Fi. A troca é sozinha, mesmo no meio da sessão, e o app continua nele até o fim | Não |
<!--/mac-->

No Android, o aparelho chama o endereço `127.0.0.1` dele mesmo, e o `adb` entrega o pedido ao computador. O `127.0.0.1` é um endereço seguro para o app, o que libera recursos que só funcionam assim, como a criptografia do navegador (WebCrypto). VPN, Wi-Fi e firewall não entram no caminho, com ou sem VPN corporativa.

<!--mac-->
No iPhone de verdade o app usa a rede local, sem abrir nada no aparelho. O iPhone e o computador precisam estar na mesma rede. Se nenhum endereço dela chega ao computador, porque a VPN tomou as duas rotas ou a rede separa os aparelhos, a última saída é o automatizador, que leva os pedidos por dentro dele. Ele só abre com **Agente pode tocar e digitar** ligado; com a chave desligada, o log diz isso, e ligá-la basta para o Runner tentar de novo. Na primeira vez ele é compilado e leva alguns minutos. O endereço da rede local não é um endereço seguro para o app; se o app exige um, como para usar a criptografia do navegador, o Runner percebe e abre o app empacotado sozinho, sem recarga ao vivo.
<!--/mac-->

Quando o caminho é a rede local, o Runner escolhe uma destas opções, nesta ordem.

- O IPv4 da rede local, quando a rota do sistema até um vizinho dessa rede sai pela própria conexão. O Runner pega o primeiro endereço privado do computador, que começa com `10.`, `192.168.` ou `172.16` a `172.31`, na conexão real de rede. Ele prefere a conexão de Wi-Fi ou cabo de rede e ignora VPN, pontes e outras conexões que um celular não alcança.
- O IPv6 da mesma conexão, quando o IPv4 não serve. Só entra um endereço fixo, que não muda a cada poucas horas. O Runner o escreve como um nome do serviço público sslip.io, que o DNS traduz de volta para esse IPv6. Por isso o aparelho precisa conseguir consultar nomes públicos.
- Nenhum dos dois. O Runner avisa e segue, mas o app pode não abrir no aparelho até a rede voltar.

O Runner julga a rede local pela rota do sistema, também no macOS. Ele pergunta a rota de um vizinho da rede, como `192.168.0.1`, porque a rota do próprio endereço do computador é sempre a interna. Com a GlobalProtect ligada, `route -n get 192.168.0.20` responde `utun4`: a VPN colocou a rede local no túnel. Nesse caso, nada do que o celular manda pela rede chega ao computador, mesmo que a conexão pareça aberta. Isso foi provado num celular com um servidor neutro, sem o Runner.

- Se nem a rede local nem o túnel do automatizador servem, o log diz por quê (por exemplo, sem time de assinatura), e o Runner continua tentando os dois.
- Em Windows, o Runner não lê a rota e não mostra aviso de VPN.
- O Runner é validado só no macOS; o que vale para Linux e Windows é o que o código faz, sem validação nesses sistemas.

### VPN que liga ou desliga no meio da sessão

Ligar ou desligar a VPN, ou a rede mudar, não derruba nem trava a sessão.

| Onde roda | O que o Runner faz quando a rede muda |
| --- | --- |
| Navegador, emulador, Simulador e Android por cabo | Nada a refazer: o caminho é o `127.0.0.1` ou o `adb reverse`. O DNS local do emulador pergunta aos servidores de DNS do computador de agora (os da VPN quando ela liga, os da rede quando ela desliga), e a janela do navegador resolve cada nome na hora. |
<!--mac-->
| iPhone pelo túnel do automatizador | Nada a refazer no app: o endereço é o `127.0.0.1` do iPhone. Se a conexão do túnel cai (cabo solto, Wi-Fi que muda), o Runner a reabre sozinho, esperando um pouco mais a cada falha seguida, até 5 segundos. |
| Android por depuração sem fio | Nada a refazer: o Runner leva a conexão do `adb` até o celular pela própria rede Wi-Fi, por fora da VPN, como faz com o iPhone. Se ela cai, ele chama o celular de novo sozinho. |
| iPhone pela rede local | O Runner confere a rede a cada 5 segundos. Quando o endereço muda e se confirma, ele refaz a rota do app e as pontes dos projetos ligados no endereço novo, prepara o app de novo e o abre. O log diz o que mudou e o que foi feito. |
<!--/mac-->

Uma requisição que a rota do Runner recusa nunca some: ela aparece na lista de rede da sessão, com o motivo (o endereço que não abriu o link da sessão, o `Host` ou a origem de outro site). A página do app nunca vem do cache do aparelho, para que um app reaberto não rode uma página antiga contra uma rota que não o conhece.

O que fica no aparelho em cada modo, com e sem o Runner, está em [Live Reload e Branch](live-reload.md).

1. Ligue o aparelho ao computador por cabo, no Android, ou à mesma rede Wi-Fi, e escolha-o em **Aparelho**. Resultado esperado: o Runner escolhe sozinho o caminho.
2. Inicie a sessão com **Desenvolver** e abra os logs, com a origem **Runner**. Resultado esperado: aparece a linha **Caminho do aparelho até este computador**, dizendo por onde o aparelho vai acessar o computador. Ela é o canal do adb, o túnel do automatizador, um endereço como `192.168.0.12` ou um nome sslip.io com o IPv6. No caso do IPv6, a linha diz o motivo.
3. Se o sistema ou o firewall do macOS pedir permissão para o Mobile Runner aceitar conexões de entrada ou usar a rede local, permita. Resultado esperado: o aparelho consegue abrir o servidor do computador.

Quando o Runner acha um endereço, a porta que ele abre para o aparelho escuta só nele, não em todas as conexões do computador. Na rede local, o endereço leva um código secreto, e só aceita aparelhos que o abriram com esse código. Pelo `adb reverse` e pelo túnel do automatizador, a porta escuta só no `127.0.0.1` do computador e todo pedido chega por um canal que o computador abriu: o código não é exigido de novo, e o nome e a origem do pedido continuam conferidos. O túnel do automatizador exige do computador um segredo que só ele conhece. O acesso termina em 12 horas ou quando a sessão para.

### 4. Informar o token e conferir o certificado da empresa

1. Em **Ajustes**, informe o token em **Download das dependências (npm)**. Se a pendência disser que o computador não reconhece um certificado, ela diz qual: peça à TI para instalá-lo no computador. Resultado esperado: a pendência de rede some sozinha, porque **Ajustes** repete a conferência a cada 20 segundos enquanto ela existe. O passo a passo está em [Ferramentas deste computador](../comecar/pre-requisitos.md).

### 5. Saber o que o Runner contorna sozinho

Estas situações aparecem com a VPN ligada. O Runner trata cada uma, e você não faz nada.

- O DNS da VPN diz que um nome público não existe, porque ele só conhece os nomes da empresa. Nesse caso o Runner pergunta a um DNS público, por HTTPS quando a VPN bloqueia os outros caminhos. Isso vale para a janela do navegador do Runner e para o emulador que o Runner liga (ele usa um DNS local do Runner). Um DNS que só demora para responder não é contornado.
<!--mac-->
- No Simulador do iPhone vale o mesmo: só as requisições daquele nome passam por uma rota do Runner no próprio Mac, sem senha e sem mudar nada no Mac nem no app.
<!--/mac-->
- O Android deixa o emulador sem internet quando a VPN bloqueia o teste dele. Nos emuladores que o Runner criou, ele refaz o teste por um caminho que a VPN deixa passar.
- A VPN troca o certificado dos servidores da internet pelo da empresa. O navegador do computador aceita, porque a TI o instalou no sistema, mas o Android recusa: a chamada falha e o app pode ficar parado na abertura. Na cópia do projeto que a sessão usa, o Runner diz ao app Android de teste para aceitar os mesmos certificados que este computador aceita. O certificado continua sendo conferido, e nada muda no seu projeto, no aparelho nem no app de produção.
<!--mac-->
- O Simulador do iPhone recusa o certificado da VPN do mesmo jeito, e o app pode ficar em branco. Antes de instalar o app, o Runner faz esse Simulador aceitar os certificados que este Mac aceita. Isso vale para todos os apps daquele Simulador e fica nele até você apagar o conteúdo dele. Num iPhone de verdade o Runner não muda nada: a TI da empresa instala o certificado no aparelho.
<!--/mac-->
- O computador usa um proxy, um intermediário que a empresa exige para sair para a internet. O Runner lê o proxy das Configurações de Rede e o entrega ao npm e ao Gradle, as ferramentas que baixam pacotes.

### Exemplo real

Projeto `loja-web`, celular Android por cabo USB, VPN ligada no computador, Live Reload:

- Em **Nova sessão**, escolha o celular em **Aparelho**. Resultado esperado: o Runner usa o canal do adb pelo cabo; a VPN não entra no caminho.
- Inicie e abra os logs, origem **Runner**. Resultado esperado: a linha **Caminho do aparelho até este computador** diz por onde o celular vai acessar o computador.
- Desligue a VPN no meio da sessão. Resultado esperado: o app continua carregando; nada é refeito.

## Se der errado

| Sintoma | O que fazer |
| --- | --- |
<!--mac-->
| Aparece “Este computador não está em uma rede que o iPhone alcance” | O computador não tem endereço de rede local, e o túnel do automatizador ainda não abriu. O Runner continua tentando. Leia no log por que o túnel não abriu, ou conecte os dois na mesma rede. |
| Aparece no log “O app não chegou a este computador pela rede” | O iPhone está em outra rede, ou o Wi-Fi não deixa os aparelhos conversarem. Não precisa fazer nada: o Runner muda para o túnel e abre o app de novo. |
| O app no aparelho abre em branco, e o caminho do aparelho até este computador é um nome sslip.io | A rede do aparelho não resolve nomes públicos. O Runner muda o iPhone para o túnel sozinho. Se o túnel não abrir, use outra rede. |
<!--/mac-->
| O app Android para na tela de abertura só com a VPN ligada | O Runner já faz o app de teste aceitar o certificado da VPN. Se continuar, a TI ainda não instalou esse certificado neste computador: peça a instalação e inicie a sessão de novo. |
<!--mac-->
| O app no Simulador fica em branco só com a VPN ligada | O Runner já faz o Simulador aceitar o certificado da VPN. Se continuar, a TI ainda não instalou esse certificado neste Mac: peça a instalação e inicie a sessão de novo. |
<!--/mac-->
| O app no aparelho não consegue chamar as APIs internas | O aparelho usa a rede dele, não a do computador. Ligue-o a uma rede que alcance o ambiente. |
| O item **Download das dependências (npm)** diz que o registro não está acessível e que as dependências deste commit ainda não foram baixadas | Confira a internet (e o proxy, se houver) e, se o registro fica numa rede privada, conecte-se a ela (VPN); depois verifique de novo. Se o registro recusar o acesso, informe o token em **Ajustes**, em **Download das dependências (npm)**. |
