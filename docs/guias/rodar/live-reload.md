# Live Reload e Branch

## Para que serve

**Live Reload** (modo **Desenvolver**) quer dizer recarregar ao vivo. Você salva um arquivo na sua pasta e o app da sessão mostra a mudança, sem iniciar nada de novo. Serve para ajustar uma tela e ver o resultado na hora. O Runner leva cada arquivo salvo para uma cópia de trabalho da sessão; a sua pasta nunca é alterada.

**Testar uma branch** roda um ponto fixo do histórico do Git: um commit da branch ou tag escolhida. No aparelho segue o mesmo caminho do Live Reload, a partir de uma cópia separada daquele commit, mas sem acompanhar a pasta: nada recarrega. O app busca as telas no Runner, que precisa estar aberto e acompanha console, rede e tela.

**Instalar o app** deixa o app completo no aparelho, sem sessão. Ele funciona sozinho, com o Runner fechado.

Dois termos: uma **branch** é uma linha de trabalho do Git, como `main`; um **commit** é um ponto salvo nessa linha, identificado por um código curto, como `3f9a1c2`.

Em **Nova sessão**, **O que você quer fazer** escolhe o modo, e cada opção diz ali mesmo o que roda, se precisa do Runner aberto, se a sessão é acompanhada e quais projetos ligados valem. **Desenvolver** já vem marcado.

| | Desenvolver | Testar uma branch | Instalar o app |
| --- | --- | --- | --- |
| O que roda | A sua pasta, com as alterações ainda sem commit | O último commit da **Branch ou tag** escolhida, numa cópia parada naquele commit | O app completo, compilado do commit da branch ou de um arquivo |
| Precisa do Runner aberto | Sim | Sim | Não: o app funciona sozinho |
| Acompanha logs, rede e tela | Sim | Sim | Não |
| Projetos ligados | Da pasta ou de uma branch, também no celular | Da pasta ou de uma branch, também no celular | O endereço publicado |
| Você salva um arquivo | O app atualiza sozinho | Nada muda; inicie uma nova sessão | Nada muda |

### Qual modo escolher

| Situação | Modo |
| --- | --- |
| Estou ajustando uma tela e quero ver o resultado ao salvar | **Desenvolver** |
| Quero testar o que está na `develop`, sem as minhas alterações, vendo console, rede e tela | **Testar uma branch** |
| Quero entregar o app a alguém que não usa o Runner | **Instalar o app**, de uma branch ([Instalar o app no aparelho](instalar-no-aparelho.md)) |
| Quero reproduzir um bug de uma versão antiga | **Testar uma branch** com a tag da versão |
| Quero testar uma branch trocando de uma para outra | **Testar uma branch**: trocar de branch não recompila o app nativo |

## Antes de começar

- Projeto cadastrado, com o **Navegador** configurado no ambiente ([Configurar o projeto](../projetos/arquivo-do-projeto.md)). O último script do Navegador é o servidor do Live Reload, inclusive para apps que rodam no aparelho. Sem ele, o app de aparelho é instalado empacotado, sem Live Reload e sem depender do Runner.
- Para Android, ferramentas e aparelho prontos ([Executar no Android](android.md)).
<!--mac-->
- Para iPhone e simulador, [Executar no iPhone e simulador](iphone-e-simulator.md).
<!--/mac-->
- No Android o caminho é o `adb`, sem depender da rede.
<!--mac-->
- Num iPhone de verdade, o app alcança o computador pela rede local; só quando ela não chega, o Runner usa o túnel do automatizador, por cabo ou Wi-Fi ([Rede e VPN](rede-e-vpn.md)).
<!--/mac-->

## Passos

### Rodar com Live Reload

1. Abra **Nova sessão**, escolha o **Projeto** e confira que **Desenvolver** está marcado. Resultado esperado: a linha **Última alteração** mostra o último commit da branch da sua pasta. Ela termina com "ainda não enviada" quando esse commit ainda não foi enviado ao servidor Git. As alterações sem commit não mudam essa linha; elas entram quando o Live Reload começa.
2. Escolha o **Ambiente** e a **Plataforma**. Resultado esperado: as plataformas que o arquivo do projeto não configura ficam desabilitadas, com o motivo "O arquivo do projeto (.mobile-runner.json) não configura esta plataforma para o ambiente e a variante escolhidos." e o link **Como configurar**.
<!--mac-->
   No Mac, **iPhone** também aparece em **Plataforma**.
<!--/mac-->
3. Num app de aparelho, escolha o **Aparelho**. Resultado esperado: o campo mostra o aparelho que o Runner vai usar ([Executar no Android](android.md) explica a lista).
4. Clique em **Iniciar sessão** e resolva as pendências da lista **Verificações**, se houver. Resultado esperado: a sessão aparece em **Sessões** com o selo **Live Reload** ao lado do estado.
5. Abra o app, altere um arquivo de interface na pasta do projeto e salve. Resultado esperado: depois que o servidor recompila, a mudança aparece no app.
6. Ao terminar, em **Sessões**, clique em **Parar**. Resultado esperado: o servidor para e a cópia de trabalho deixa de acompanhar a sua pasta.

### Rodar com Branch

1. Em **Nova sessão**, escolha **Testar uma branch**. Resultado esperado: o campo **Branch ou tag** aparece.
2. Clique em **Branch ou tag** e digite parte do nome, ou cole o código do commit. Resultado esperado: a lista mostra os grupos **Branches**, **Tags** e **Commit**; quando o nome não bate com nada, a lista oferece **Usar a branch** com o nome digitado, para uma branch enviada depois da última atualização.
3. Num app de aparelho, escolha o **Aparelho**; a sessão precisa dele para saber onde abrir o app. Resultado esperado: o campo mostra o aparelho que o Runner vai usar.
4. Clique em **Iniciar sessão**. Resultado esperado: a sessão roda o commit escolhido, e as alterações sem commit da pasta não entram. O app abre no aparelho e carrega as telas pelo Runner, com o selo **Branch no Runner** ao lado do estado.
5. Para trocar de branch, pare a sessão e inicie outra com a nova **Branch ou tag**. Resultado esperado: se a pasta nativa do projeto (`ios/` ou `android/`) é a mesma, o Runner reaproveita o app já compilado e a sessão abre sem compilar de novo.
6. Para só deixar o app no aparelho, sem sessão, escolha **Instalar o app** em vez de **Testar uma branch** ([Instalar o app no aparelho](instalar-no-aparelho.md)). Resultado esperado: o app fica no aparelho e funciona sem o Runner.

### Exemplo real

Projeto `loja-web`, ambiente `homologacao`, celular Android ligado na mesma rede Wi-Fi do computador:

- Você ajusta o cabeçalho da página. Escolhe **Desenvolver**, **Android** e o celular em **Aparelho**. Salva `header.component.html` e vê a mudança no celular em seguida.
- Para mostrar a versão pronta ao time, escolhe **Instalar o app**, a tag `v1.4.0` em **Branch ou tag** e clica em **Instalar no aparelho**. O app fica no celular, sem o Runner, e pode ser aberto por quem não usa o computador.

### O que você vê

Em **Sessões**, o estado e as linhas de apoio contam o que acontece:

- No navegador, o selo é só **Live Reload**.
- Num aparelho, o selo muda conforme o app pede telas ao computador.
- A nota sob a barra diz se o app depende do Runner.

No Live Reload, o selo fica na barra da sessão, ao lado do estado. Ele tem quatro formas; passar o mouse sobre ele mostra a frase completa.

| Selo | Quer dizer |
| --- | --- |
| **Live Reload** | A sessão acompanha a sua pasta. É o que aparece no navegador. |
| **Live Reload · conectado** | O app do aparelho já carregou a partir do computador. Continua assim enquanto você usa o app, sem pedidos novos. |
| **Live Reload · aguardando** | O app abriu, mas ainda não pediu nada ao computador. |

Num aparelho, o Runner espera até 60 segundos pelo primeiro pedido antes de dar a sessão como pronta; nesse tempo o estado fica em **Iniciando**. Sob a barra, a nota diz o que o app depende:

- App de Desenvolver ou de Testar uma branch: "Este app precisa do Runner aberto; para usar sem ele, escolha Instalar o app."

### O que acontece em cada situação

| Situação | Desenvolver e Testar uma branch | Instalar o app |
| --- | --- | --- |
| Sessão ativa, Runner aberto | O app carrega as telas pelo Runner: em Desenvolver mostra a sua pasta e atualiza ao salvar; em Testar uma branch mostra o commit escolhido, parado. Console, rede e tela chegam aos logs. | O app roda sozinho. |
| Parar a sessão | O Runner remove o app do aparelho e o log diz isso (um app de loja que você não deixou apagar fica, e o Runner avisa). | Não há sessão: o app continua no aparelho. |
| Fechar o Runner | A sessão para, o app sai do aparelho e, se o Runner fechar à força, o app avisa que perdeu o Runner. | O app continua funcionando. |
| Trocar de branch | Pare e inicie outra sessão com a nova branch; o app nativo já compilado é reaproveitado quando a pasta nativa é a mesma. | Instale de novo; a instalação substitui o app. |
| Parar no meio da preparação | O Runner desfaz o que preparou e não deixa sessão nem servidor para trás. | A instalação para antes de chegar ao aparelho; depois que o app é instalado ela termina. |
| Instalar um app que já está lá | A instalação é sempre limpa: o Runner desinstala o app de desenvolvimento com a mesma identificação (os dados do app no aparelho são apagados, e o log diz isso) e instala de novo. O app de outro ambiente, com outra identificação, fica intacto. App que veio da loja ou é uma versão final não é apagado. | A instalação começa do zero. |
| Rede do computador trocada durante a sessão (VPN que liga ou desliga, outra Wi-Fi) | Pelo `adb reverse` e pelo túnel do automatizador, nada muda no app; o túnel que cai é reaberto sozinho. Pela rede local, o Runner refaz a rota e as pontes dos projetos ligados e, se o endereço mudou, prepara e abre o app de novo com o endereço novo. A sessão segue em execução. | Não se aplica: o app não usa o computador. |
| Aparelho sem caminho até o computador | O app pode não abrir; o Runner avisa. | O app abre normalmente. |
| Mais de 12 horas de sessão | O acesso do aparelho ao computador termina; inicie uma nova sessão. | Sem limite: o app é completo. |
| Android (emulador, cabo USB ou depuração sem fio) | O caminho é o `adb reverse` e não depende de Wi-Fi nem de VPN. | Não se aplica. |
<!--mac-->
| Simulador | O caminho é o endereço local do computador e não depende de Wi-Fi nem de VPN. | Não se aplica. |
<!--/mac-->

### Como o caminho até o aparelho é escolhido

Em Desenvolver e em Testar uma branch, o app do aparelho busca as telas no computador. O Runner escolhe o caminho pelo tipo de aparelho:

- Android (emulador, cabo USB ou depuração sem fio): o `adb reverse` leva a porta do aparelho até o computador, num endereço seguro (`127.0.0.1`). VPN e Wi-Fi não entram no caminho.
<!--mac-->
- iPhone de verdade: o app chama o `127.0.0.1` do próprio iPhone, e o agente do Runner no aparelho entrega o pedido ao computador por uma conexão que o computador abriu, pelo cabo ou pelo Wi-Fi. É o `adb reverse` do iPhone: VPN e rede local não entram no caminho, e o endereço é seguro para o app (WebCrypto funciona). O agente abre mesmo com o controle do aparelho desligado.
- iPhone de verdade quando o agente não abre (sem time de assinatura, por exemplo): o Runner usa o endereço do computador na rede local e diz no log por que o túnel não abriu. Esse endereço não é seguro para o app: se o app usa WebCrypto e falha por isso, o Runner refaz sozinho a sessão com o app empacotado, que tem a origem segura dele, e guarda isso para esse projeto neste iPhone (a recarga automática fica desligada nele; o log diz isso).
<!--/mac-->

O aviso de VPN aparece só quando o Runner mede que a rota da rede local passa pelo túnel da VPN e o túnel do automatizador não abriu. No macOS e no Linux ele lê a rota de um vizinho da rede; no Windows o Runner não lê a rota. Detalhes em [Rede e VPN](rede-e-vpn.md).

A WebView do app fica depurável só na cópia que a sessão compila, em qualquer aparelho, e o log avisa. O observador de **Testar uma branch** também funciona em páginas com política de segurança estrita (CSP).

## Se der errado

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "O app foi fechado no aparelho. A sessão continua ativa: abra o app de novo no aparelho para voltar a ver o console e a rede dele." | O Runner percebeu que o app não está aberto. Ele não fecha nem abre o app. | Abra o app no aparelho. A mensagem "O app voltou a abrir no aparelho." confirma. |
| "O aparelho não está mais conectado a este computador. A sessão continua ativa: reconecte o aparelho, ou ligue o emulador, e abra o app." | O aparelho foi desconectado ou o emulador desligou. A sessão não fecha por isso. | Reconecte o aparelho ou ligue o emulador e abra o app. |
| O app de Desenvolver ou de Testar uma branch não abre depois que o Runner fechou | Ele busca as telas no computador, que agora está fechado. | Para um app que funciona sozinho, use **Instalar o app**. |
<!--mac-->
| No iPhone, o selo continua em **aguardando** | O app ainda não chegou ao computador pela rede. | Espere: o Runner muda para o túnel do iPhone e abre o app de novo sozinho. |
<!--/mac-->
| O selo continua em **aguardando** | O app ainda não chegou ao computador. | Confira se o app está aberto no aparelho. |
| O app abre em branco depois de trocar de rede | Pela rede local, o log traz "O endereço do computador na rede mudou depois que o app foi preparado, e o app ainda usa o antigo." | O Runner ajusta o app sozinho quando a mudança se confirma; o log diz quando terminou. Veja [Rede e VPN](rede-e-vpn.md). |
| Salvei um arquivo e nada mudou | `package.json`, `package-lock.json`, `angular.json` e `capacitor.config` não são aplicados na sessão em andamento. | Inicie uma nova sessão depois de mexer nesses arquivos. |
| Trocou de branch na pasta e o app não acompanhou | O app continua na branch em que a sessão começou, e o log avisa. | Inicie de novo para usar a nova branch. |
| "O projeto tem um item que o Live Reload não sincroniza (link ou arquivo especial)" | Há um link simbólico, um atalho que aponta para outro arquivo. | Troque o link pelo arquivo de verdade e reinicie a sessão. |
| "Sem o servidor web configurado para este ambiente, o app é instalado empacotado, sem Live Reload" (ou "o app abre completo no aparelho e o Runner só o observa", em Testar uma branch) | O ambiente não tem o Navegador configurado. | Configure o **Navegador** do ambiente no [arquivo do projeto](../projetos/arquivo-do-projeto.md) e inicie de novo. |
| A recarga da página se repete sem parar, com o aviso **Causa provável: …** | O Runner viu recargas seguidas. A causa provável (CSP, service worker, rede ou CORS, mesmo endereço, alternância entre endereços) vem do que ele observou; os endereços das recargas ficam nos logs. | Confira a causa indicada e os endereços nos logs. Se o app precisa abrir sem o Runner, use **Instalar o app**. |
| O aviso diz que o servidor recusou a origem do Live Reload por CORS | O servidor do app não aceita o pedido do aparelho por ser de outra origem. | Use **Instalar o app**: o app roda sozinho, sem o Runner. |

Para outros erros, veja [Resolver problemas](../problemas/problemas.md). Para ligar o app a outro projeto que roda no seu computador, veja [Projetos ligados](../projetos/projetos-ligados.md).
