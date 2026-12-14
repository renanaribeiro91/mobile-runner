# Live Reload e Branch

## Para que serve

**Live Reload** quer dizer recarregar ao vivo. Você salva um arquivo na sua pasta e o app da sessão mostra a mudança, sem iniciar nada de novo. Serve para ajustar uma tela e ver o resultado na hora. O Runner leva cada arquivo salvo para uma cópia de trabalho da sessão; a sua pasta nunca é alterada.

**Branch** roda um ponto fixo do histórico do Git: um commit da branch ou tag escolhida. O app é compilado por inteiro a partir dele e, no aparelho, funciona sozinho, sem o Runner.

Dois termos: uma **branch** é uma linha de trabalho do Git, como `main`; um **commit** é um ponto salvo nessa linha, identificado por um código curto, como `3f9a1c2`.

Em **Nova sessão**, **O que você quer fazer** escolhe o modo. **Desenvolver** (Live Reload) já vem marcado; **Testar uma branch** roda um commit fixo.

| | Live Reload | Branch |
| --- | --- | --- |
| Código que roda | A branch da sua pasta, com as alterações ainda sem commit | O último commit da **Branch ou tag** escolhida |
| Onde roda | Numa cópia de trabalho que acompanha a sua pasta | Numa cópia separada, parada naquele commit |
| Você salva um arquivo | O app atualiza sozinho | Nada muda; inicie uma nova sessão |
| Para que serve | Desenvolver e ajustar a tela | Testar uma branch, uma tag (nome fixo dado a um commit) ou um commit específico |

![Live Reload e Branch: de onde vem o app no aparelho e de quem ele depende](img/runner-live-reload-ou-branch.svg)

### Qual modo escolher

| Situação | Modo |
| --- | --- |
| Estou ajustando uma tela e quero ver o resultado ao salvar | **Desenvolver** (Live Reload) |
| Quero testar o que está na `develop`, sem as minhas alterações | **Testar uma branch** |
| Quero entregar o app a alguém que não usa o Runner | **Instalar o app**, de uma branch ([Instalar o app no aparelho](instalar-no-aparelho.md)) |
| Quero reproduzir um bug de uma versão antiga | **Testar uma branch** com a tag da versão |

## Antes de começar

- Projeto cadastrado, com o **Navegador** configurado no ambiente ([Configurar o projeto](arquivo-do-projeto.md)). O último script do Navegador é o servidor do Live Reload, inclusive para apps que rodam no aparelho. Sem ele, o app de aparelho é instalado empacotado, sem Live Reload.
- Para Android, ferramentas e aparelho prontos ([Executar no Android](android.md)).
<!--mac-->
- Para iPhone e simulador, [Executar no iPhone e simulador](iphone-e-simulator.md).
<!--/mac-->
- Num aparelho de verdade, o aparelho precisa alcançar o computador: por cabo USB no Android, ou pela mesma rede Wi-Fi ([Rede e VPN](rede-e-vpn.md)).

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
3. Clique em **Iniciar sessão**. Resultado esperado: a sessão roda o commit escolhido, e as alterações sem commit da pasta não entram.
4. Para só deixar o app no aparelho, sem sessão, escolha **Instalar o app** em vez de **Testar uma branch** ([Instalar o app no aparelho](instalar-no-aparelho.md)). Resultado esperado: o app fica no aparelho e funciona sem o Runner.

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
| **Live Reload · conectado** | O app do aparelho pediu uma tela ao computador no último minuto. |
| **Live Reload · aguardando** | O app abriu, mas ainda não pediu nada ao computador. |
| **Live Reload · ocioso** | O app já pediu telas antes, mas nenhuma no último minuto. |

Num aparelho, o Runner espera até 60 segundos pelo primeiro pedido antes de dar a sessão como pronta; nesse tempo o estado fica em **Iniciando**. Sob a barra, a nota diz o que o app depende:

- App de Live Reload: "Este app precisa do Runner; para usar sem ele, instale pela Branch."
- App de Branch: "Instalado em" seguido do aparelho e "funciona sem o Runner."

### O que acontece em cada situação

| Situação | Live Reload | Branch |
| --- | --- | --- |
| Sessão ativa, Runner aberto | O app mostra o código da sua pasta e atualiza ao salvar. | O app roda sozinho. Console, rede e página chegam aos logs enquanto o aparelho alcança o computador. |
| Parar a sessão | O Runner fecha o app no aparelho. | O app continua no aparelho; só os logs param. |
| Fechar o Runner | A sessão para e o app fecha. | O app continua funcionando e deixa de enviar logs. |
| Instalar sem sessão e sair | Não existe: "O Live Reload só funciona durante uma sessão." | O app fica completo no aparelho, sem observador e sem rota. |
| Instalar por cima de um app que já está lá | A instalação substitui o app, de Live Reload ou de Branch. | A instalação substitui o app, de Live Reload ou de Branch. |
| Rede do computador trocada durante a sessão | O Runner refaz a rota e, se o endereço mudou, compila e instala o app de novo com o endereço novo. | O app continua funcionando e fica sem observar até a próxima sessão. |
| Aparelho sem caminho até o computador | O app pode não abrir; o Runner avisa. | O app abre normalmente. Sem caminho, ele é gerado sem observador. |
| Mais de 12 horas de sessão | O acesso do aparelho ao computador termina; inicie uma nova sessão. | Sem limite: o app é completo. |
| Emulador Android e cabo USB | O caminho é fixo e não depende de Wi-Fi nem de VPN. | O mesmo caminho serve ao observador. |
<!--mac-->
| Simulador | O caminho é o endereço local do computador e não depende de Wi-Fi nem de VPN. | O mesmo caminho serve ao observador. |
<!--/mac-->

### Como o caminho até o aparelho é escolhido

No Live Reload, o app do aparelho busca as telas no computador. O Runner escolhe o caminho pelo tipo de aparelho:

- Emulador Android: chama o computador pelo endereço próprio do emulador, que não depende de rede.
- Android por cabo USB: o cabo leva a porta do aparelho até o computador. VPN e Wi-Fi não entram no caminho.
- Aparelho por Wi-Fi: o Runner usa o endereço do computador na rede local. Com a VPN ligada no macOS, esse caminho continua na rede local.

O aviso de VPN aparece só quando o Runner mede que a rota da rede local passa pelo túnel da VPN e não há outro caminho. Isso depende do sistema: no macOS a medição nunca aponta desvio, e no Windows o Runner não lê a rota. Detalhes em [Rede e VPN](rede-e-vpn.md).

## Se der errado

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "O app foi fechado no aparelho. A sessão continua ativa: abra o app de novo no aparelho para voltar a ver o console e a rede dele." | O Runner percebeu que o app não está aberto. Ele não fecha nem abre o app. | Abra o app no aparelho. A mensagem "O app voltou a abrir no aparelho." confirma. |
| "O aparelho não está mais conectado a este computador. A sessão continua ativa: reconecte o aparelho, ou ligue o emulador, e abra o app." | O aparelho foi desconectado ou o emulador desligou. A sessão não fecha por isso. | Reconecte o aparelho ou ligue o emulador e abra o app. |
| O app de Live Reload não abre depois que o Runner fechou | Ele busca as telas no computador, que agora está fechado. | Para um app que funciona sozinho, use **Instalar o app**. |
| O app de Branch funciona, mas o console e a rede não aparecem | O observador só entra no app se o aparelho alcançava o computador na compilação, e só entrega com a sessão aberta. | Inicie uma nova sessão com o aparelho no mesmo caminho do computador. |
| O selo continua em **aguardando** | O aparelho não alcança o computador. O log traz "O aparelho não fez nenhuma requisição ao computador em 60 s" com o que conferir. | Confira se os dois estão na mesma rede, ou use o cabo no Android. |
| O app abre em branco depois de trocar de rede | Com Live Reload, o log traz "O endereço do computador na rede mudou depois que o app foi preparado, e o app ainda usa o antigo." | Inicie uma nova sessão para o app usar o endereço atual. Veja [Rede e VPN](rede-e-vpn.md). |
| Salvei um arquivo e nada mudou | `package.json`, `package-lock.json`, `angular.json` e `capacitor.config` não são aplicados na sessão em andamento. | Inicie uma nova sessão depois de mexer nesses arquivos. |
| Trocou de branch na pasta e o app não acompanhou | O app continua na branch em que a sessão começou, e o log avisa. | Inicie de novo para usar a nova branch. |
| "O projeto tem um item que o Live Reload não sincroniza (link ou arquivo especial)" | Há um link simbólico, um atalho que aponta para outro arquivo. | Troque o link pelo arquivo de verdade e reinicie a sessão. |
| "Sem o servidor web configurado para este ambiente, o app é instalado empacotado, sem Live Reload" | O ambiente não tem o Navegador configurado. | Configure o **Navegador** do ambiente no [arquivo do projeto](arquivo-do-projeto.md) e inicie de novo. |

Para outros erros, veja [Resolver problemas](problemas.md). Para ligar o app a outro projeto que roda no seu computador, veja [Projetos ligados](projetos-ligados.md).
