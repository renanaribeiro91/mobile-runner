# Ferramentas deste computador

## Para que serve

A tela **Ajustes** mostra o que o Runner encontrou no computador, instala o que for possível e ajuda com a rede da empresa. Ela responde se este computador consegue rodar projetos. Se um projeto específico está pronto, quem responde é a aba **Visão geral** dele.

Uma ferramenta é um programa que o Runner usa por baixo dos panos. O Node.js roda os scripts do projeto. O Java e o Android SDK compilam apps Android.

As ferramentas ficam em grupos, um por plataforma. O menu lateral mostra um número ao lado de **Ajustes** com as pendências que impedem uma sessão: as do navegador, as de rede e as das plataformas que algum projeto seu usa.

| Grupo | O que reúne | O Runner instala? |
| --- | --- | --- |
| **Para rodar no navegador** | Git, Node.js, npm, registro npm e espaço em disco | Sim; o Git usa o instalador do próprio sistema |
| **Para rodar no Android** | Java, Android SDK, conexão com o aparelho, emulador e Android Studio (opcional) | Sim |
<!--mac-->
| **Para rodar no iPhone** | Xcode, conta Apple, CocoaPods e simulador do iPhone | CocoaPods e simulador sim; para o Xcode e a conta Apple, o Runner abre o lugar certo e você conclui |
<!--/mac-->
| **Rede e segurança** | Acesso do projeto ao registro npm, proxy, certificado da empresa e firewall | A TI instala o certificado no computador |

### Versão nova de uma ferramenta

Quando sai uma versão nova de algo que você já tem, a linha continua em **Pronto** e mostra a sua versão, a nova, a palavra **opcional** e o botão **Atualizar**. Você pode ficar na versão que tem: nada é atualizado sem o seu clique e isso não conta como pendência.

O Runner confere o Android Studio, a conexão com o aparelho Android e o emulador na página oficial da Google. Sem internet, a tela mostra o que já sabia. Java e Node.js ficam de fora: a versão certa é a que cada projeto pede.

- **Android Studio:** feche o programa antes. As suas configurações e projetos ficam.
- **Conexão e emulador Android:** cada um tem o seu botão e pede que nenhuma sessão Android esteja rodando. Os aparelhos virtuais ficam.
<!--mac-->
- **Xcode:** a versão nova é conferida na App Store e o botão abre a página dele lá. Quando o download começa, a linha mostra **Baixando na App Store…** com a porcentagem, mesmo que você tenha começado direto na App Store; para pausar ou cancelar, use a App Store. Se a versão nova pede um macOS mais novo que o seu, a linha diz qual. Depois de uma versão nova, a Apple pode pedir para aceitar os termos de novo: a linha do Xcode fica em **Falta** com **Aceitar os termos do Xcode**. Você aceita ali mesmo e o Mac pede a senha; o CocoaPods e os simuladores que você já tinha continuam instalados.
<!--/mac-->

Cada ferramenta anda sozinha: enquanto uma instala ou atualiza, os botões das outras continuam valendo. Duas que mexem no mesmo Android SDK não rodam ao mesmo tempo: a segunda mostra **Na fila…** e começa quando a primeira termina.

### O que cada item é

Cada linha da tela é uma ferramenta ou uma condição do computador. Cada uma mostra o estado **Pronto**, **Atenção** ou **Falta** e, quando falta, a orientação.

| Item | O que é | Para que o Runner precisa |
| --- | --- | --- |
| **Git** | O programa que guarda o histórico do código. | Ler as versões (branches e tags) do projeto e copiar o código. |
| **Node.js** | O programa que roda JavaScript fora do navegador. | Rodar os scripts do projeto, como `ng serve`. A versão é a que o projeto pede. |
| **npm** | O gerenciador de pacotes que vem com o Node.js. | Baixar as dependências. |
| **Download das dependências (npm)** | O acesso ao servidor de onde as dependências são baixadas. | Instalar as dependências do projeto. O token só é pedido quando o endereço é privado; fora disso, a linha fica em **Opcional**. |
| **Espaço em disco** | Os GB livres no computador. | Guardar cópias, dependências e gravações. A recomendação é 15 GB livres. |
| **Java** | A plataforma que o Gradle, o compilador do Android, usa. | Compilar apps Android. Cada projeto usa a versão que ele pede. |
| **Android SDK** | O conjunto de ferramentas oficiais do Android. | Compilar e instalar apps Android. |
| **Android Studio** | O programa do Google para abrir e editar código Android. | É opcional: os apps rodam sem ele. O botão instala para quem também vai mexer no código Android. |
| **Conexão com o aparelho Android** | O `adb`, o programa que conversa com o celular Android. | Instalar o app e ler os logs do aparelho. |
| **Emulador Android** | Um celular Android virtual que roda no computador. | Rodar o app sem um celular de verdade. |
| **Aceleração do emulador** | Um recurso do sistema que deixa o emulador rápido. Só aparece no Windows (WHPX) e no Linux (KVM). | Ligar o emulador sem lentidão. |
| **unzip** | Um programa que abre arquivos `.zip`. Só aparece no Linux. | Ferramenta de sistema que o Runner confere no Linux. |
<!--mac-->
| **Xcode** | O ambiente da Apple para criar apps de iPhone. | Compilar o app do iPhone. |
| **Conta Apple no Xcode** | A sua conta Apple, pessoal ou da empresa, dentro do Xcode. | Assinar o app para um iPhone de verdade. O Simulador não pede. |
| **CocoaPods** | O gerenciador das bibliotecas nativas do iPhone. | Preparar o projeto do iPhone. Não é pedido se os seus projetos usam o Swift Package Manager. |
| **Simulador do iPhone** | Um iPhone virtual que roda no Mac. | Rodar o app sem um iPhone de verdade. |
| **Firewall do macOS** | O bloqueio de conexões de entrada do Mac. | Deixar o iPhone e o QR alcançarem o computador. Fica em **Atenção** quando o firewall bloqueia o Runner. |
<!--/mac-->
| **Rede do projeto** | A conexão com o servidor de dependências do projeto. | Baixar as dependências. Pede VPN quando o servidor fica na rede da empresa. |
| **Certificado corporativo** | Um arquivo que a TI da empresa fornece para o computador confiar nos servidores internos. | Baixar dependências em redes que inspecionam o tráfego. |

O estado de cada item quer dizer:

| Estado | Significado | O que fazer |
| --- | --- | --- |
| **Pronto** | O item está certo. | Nada. |
| **Atenção** | O item funciona, mas tem um alerta. Não impede uma sessão. | Leia a mensagem e decida. |
| **Falta** | O item impede rodar. | Use o botão do item. |
| **Opcional** | O item não está aqui e não faz falta para rodar. Não entra na conta dos prontos. | Instale se for usar. |

O que roda em cada sistema:

<!--mac-->
- macOS: navegador, Android, iPhone e Simulator.
<!--/mac-->
- Windows e Linux: navegador e Android.
- Só o macOS foi validado em máquina real. Em Windows e Linux, os caminhos e comandos são conferidos por testes, sem execução em máquina real.

O que o Runner instala fica na pasta de dados dele (`~/.mobile-runner`) e não troca nada do computador. O Node e o Java pedidos por cada projeto, o Android SDK e o emulador funcionam assim. O Android Studio é um programa seu e fica no lugar de costume: na pasta Aplicativos do Mac, em Arquivos de Programas no Windows e em `~/android-studio`, com atalho no menu, no Linux.

## Antes de começar

Abra o Mobile Runner. Para Android, tenha um aparelho com a depuração USB autorizada, ou deixe o Runner instalar o emulador.
<!--mac-->
Para iPhone, use um Mac com Xcode instalado e um simulador ou um iPhone conectado.
<!--/mac-->

## Passos

### Conferir o computador

1. Abra **Ajustes**. Resultado esperado: o Runner confere ao abrir a tela e mostra o contador, por exemplo "5 de 7 prontos". Em cada grupo, os itens que faltam vêm primeiro, com **Falta** ou **Atenção** e a orientação.
2. Depois de resolver algo, clique em **Verificar de novo**. Resultado esperado: o contador é atualizado. Enquanto falta algo, o Runner também confere quando a janela dele volta ao primeiro plano ou a rede volta; com tudo pronto, só confere ao abrir a tela ou no botão. Com pendência de rede, confere também a cada 20 segundos enquanto a janela está à vista, com intervalos cada vez maiores (até 2 minutos) se nada mudar.

### Preparar um computador novo

1. Em **Projetos**, adicione os projetos em que você vai trabalhar. Resultado esperado: **Ajustes** passa a conferir o que cada um pede, como a versão do Java.
2. Em **Ajustes**, clique em **Instalar o que falta**. O botão aparece quando faltam dois itens ou mais, com a quantidade ao lado. Marque só o que você quer e confirme. O que é opcional, como o Android Studio, começa desmarcado; o Java fica marcado enquanto algo do Android precisar dele. Para um item só, use o botão da linha dele. Resultado esperado: o Runner instala um item de cada vez, na ordem certa, e mostra "Instalando 1 de 4". Se um falhar, a linha dele diz o motivo e os outros continuam. O Android Studio, se você marcar, fica por último, porque o download é grande (cerca de 1,5 GB): em uma internet lenta pode passar de meia hora, e você já pode usar o Runner enquanto isso.
   - Para o Android, os termos do Google aparecem uma vez, antes de começar.
   - No Linux, o sistema pede a sua senha para o Git e o unzip. No Windows, ele pode pedir permissão para o Git e o Android Studio.
<!--mac-->
3. Para o iPhone, o Runner abre o Xcode na App Store. Instale, volte ao Runner e use **Aceitar os termos do Xcode**: você lê e aceita ali mesmo, e o Mac pede a senha de um administrador (o Runner não a vê). Resultado esperado: a linha do Xcode fica em **Pronto** e o Runner oferece o CocoaPods e o simulador.
4. Para um iPhone de verdade, use **Abrir Xcode** na linha **Conta Apple no Xcode** e entre com a sua conta em **Settings > Accounts** (**Ajustes > Contas**). Resultado esperado: a linha fica em **Pronto**. Se um projeto assina com a equipe de uma empresa, a linha diz qual é: entre com uma conta que faz parte dela. A conta que já está no Xcode é reconhecida, sem entrar de novo.
<!--/mac-->

### Cada projeto com o seu Java

O Runner lê nos arquivos do projeto qual Java ele pede. Se um projeto pede o 21 e outro o 17, os dois ficam instalados e cada um usa o seu; o Java que você já tinha não muda. Quando falta uma versão, **Ajustes** diz qual projeto a pede. Se você iniciar a sessão antes, o Runner instala a versão nessa hora.

### Instalar o que falta

1. No item pendente, clique no botão de instalar. Resultado esperado: a linha mostra o andamento, por exemplo "312 MB de 1,7 GB (18%)", e **Cancelar** interrompe a instalação.
   - Os botões são **Instalar Node** seguido da versão que o projeto pede (por exemplo, Instalar Node 22), **Instalar Java** (com a versão, quando um projeto pede uma que falta), **Instalar Android SDK**, **Instalar emulador Android** e **Instalar Android Studio**.
2. Para o Android SDK e o emulador, leia os termos do Google na janela **Termos do Android SDK** e clique em **Aceitar e instalar**. Resultado esperado: o Runner instala o SDK e, no caso do emulador, cria o aparelho virtual `mobile-runner-<api>`, em que `<api>` é a versão do Android.
3. Se faltar o Java, o botão vira **Instalar Java e Android SDK** (ou **Instalar Java e emulador Android**) e a linha mostra "Etapa 1 de 2, Java". Resultado esperado: o Runner instala o Java e segue para a segunda etapa sozinho.
4. Clique em **Verificar de novo**. Resultado esperado: o item sai das pendências.

**Instalar Git** usa o instalador do próprio sistema: no Windows, o winget; no Linux, o gerenciador de pacotes, com a sua senha pedida pelo sistema.
<!--mac-->
No Mac é o instalador da Apple, que também traz as ferramentas de linha de comando. Conclua lá e volte ao Runner, que confere sozinho.
<!--/mac-->
<!--mac-->
No Mac, o Runner também instala o simulador (**Instalar simulador do iPhone**, que baixa o iOS pelo Xcode que você já tem) e o CocoaPods (**Instalar CocoaPods**, que traz tudo o que ele usa, não depende do Ruby nem do Xcode do Mac e não pede senha). A Apple só entrega o Xcode pela sua conta: **Instalar Xcode** abre a página dele na App Store e **Aceitar os termos do Xcode** mostra o contrato da Apple e registra o seu aceite, e **Abrir Xcode** abre o que já está no Mac, para a conta. O Runner nunca vê a sua senha.
<!--/mac-->

### Informar o token

Use esta parte quando a empresa exige token para baixar dependências. Um **token** é uma senha de acesso gerada para você, como `npm_AbCdEf123456`, que a equipe responsável pelo download das dependências da empresa fornece. O item de rede tem o atalho **Informar token**, que leva direto ao campo.

1. Em **Ajustes**, abra **Download das dependências (npm)**, digite o token em **Token** e clique em **Salvar token**. Resultado esperado: o bloco diz **Token encontrado**.
   - O token fica no cofre do sistema; se o seu `.npmrc` já tem o token, não é preciso informar.
   - O bloco fica sempre em **Ajustes**: para trocar um token que mudou, informe o novo em **Novo token**.

### Certificado da empresa

Confiar num certificado é do computador, não do Runner: a TI instala o certificado da empresa no sistema (no Mac, em **Acesso às Chaves**), e o Runner lê sozinho o que o computador confia. Ele só confere os servidores de onde os projetos cadastrados baixam dependências. Quando um deles usa um certificado que o computador não reconhece, **Ajustes** mostra a pendência com o servidor, o nome do certificado que falta e, se for o caso, quando a cópia instalada venceu. Peça à TI para instalar esse certificado e clique em **Verificar de novo**.

### Liberar espaço

O Runner guarda dependências, versões do Node, o Android e registros das sessões. Com o tempo isso ocupa disco, e o item **Espaço em disco** mostra os GB livres e recomenda 15 GB. Cópias de sessões paradas, apps antigos, restos de atualização, cópias do Live Reload de projetos removidos e pastas temporárias esquecidas o Runner apaga sozinho: pouco depois de abrir, ao parar uma sessão e depois de uma atualização. Nada disso aparece como escolha, e o app mais recente de cada projeto e o app de cada sessão em andamento ficam. Quando o computador está parado, o Runner também faz as dependências iguais de projetos parecidos ocuparem o espaço uma vez só (no Mac e no Linux, com cópias que dividem o mesmo espaço no disco e nunca se alteram uma à outra); o que volta aparece no item **Espaço em disco**.

1. Em **Ajustes**, abra **Liberar espaço**. Resultado esperado: a lista **O que o Runner ocupa** mostra cada item com o tamanho (**Calculando…** até chegar) e uma linha do que é e do que acontece depois. Só aparece o item que tem algo para sair; um item em uso por uma sessão ou pelo emulador aparece sem poder marcar, dizendo quando fica disponível.
Cada item tem caixa de seleção:

| Item | O que acontece depois |
| --- | --- |
| **Dependências dos projetos** | Pacotes que os projetos baixaram (npm e Git). A próxima execução de cada projeto baixa tudo de novo e demora mais; as de uma sessão em andamento ficam. |
| **Versões do Node** | Baixado de novo na próxima execução que peça a versão. |
| **Android** | Android SDK, Java e o emulador que o Runner criou (`mobile-runner-<versão>`). Para rodar no Android de novo, instale em **Ajustes** (download de alguns GB). Seus aparelhos e os emuladores que você criou não mudam. Com um emulador ligado, o item fica disponível quando ele desligar. |
| **Registros e gravações das sessões** | As sessões encerradas somem da lista de **Sessões**; as em andamento ficam. |
| **Cópias do Live Reload** | A próxima execução com Live Reload usa a pasta do projeto. Cópias com alterações suas (sem commit, sem push, ou guardadas em stash) e as em uso por uma sessão ficam, e a lista diz quais. |
<!--mac-->
| **iPhone** | CocoaPods e o app de controle que o Runner coloca no iPhone e no Simulador. O app de controle é refeito na próxima sessão; o CocoaPods volta pelo botão **Instalar CocoaPods**, em **Ajustes**. |
<!--/mac-->

Só aparece o que pode sair. O app, as configurações e as senhas salvas nunca são apagados e não entram na lista.

2. Marque o que quer liberar e clique em **Liberar** com o tamanho. Resultado esperado: a confirmação lista o que será apagado, com tamanho e consequência, e o que fica; a remoção não pode ser desfeita.
   - Depois a tela mostra quanto foi liberado e, se o sistema negar a remoção de algo, o que continua ocupando espaço e o motivo (código do erro).

Com sessão em andamento, os itens ficam bloqueados: pare as sessões antes. Se não houver nada a apagar, a tela diz **Não há nada para liberar agora.**

As sobras que uma atualização deixa em `previous/` (`.discard-*`, `.swap`) o macOS às vezes não deixa apagar na hora da troca; por isso o Runner as varre ao fim da atualização, pouco depois de abrir e ao parar uma sessão.

### Conferir um projeto

1. Em **Projetos**, abra o projeto e fique em **Visão geral**. Resultado esperado: a verificação roda sozinha e o título mostra **Pronto para rodar** ou o que falta, para o ambiente e a plataforma que aparecem logo abaixo.
2. Leia os itens pendentes. Resultado esperado: itens que dependem do computador trazem o botão **Abrir Ajustes**. Se aparecer **Não foi possível verificar**, clique em **Tentar de novo**.
3. Em **Nova sessão**, a verificação vale para o projeto, o ambiente e a plataforma escolhidos. Resultado esperado: a lista **Verificações** mostra o que falta antes de você clicar em **Iniciar sessão**.

### Exemplo real

Um Mac novo, sem nada instalado, para rodar a Loja no navegador e no Android:

- Em **Ajustes**, o contador mostra "2 de 7 prontos". Em **Para rodar no navegador**, o **Node.js** está em **Falta**.
- Você clica em **Instalar o que falta**, confere o que está marcado, lê os termos do Android e clica em **Aceitar e instalar**.
- O Runner instala o Node, o Java que a Loja pede, o Android SDK e o emulador, um depois do outro. O contador sobe e os itens saem das pendências.

## Se der errado

### “O Node que o projeto usa não está instalado.”

Clique em **Instalar Node** no item e depois em **Verificar de novo**.

### “Este sistema não tem um instalador que o Runner possa usar para esta ferramenta.”

Aparece no Windows sem o winget e no Linux sem a janela de senha do sistema (`pkexec`) ou com um gerenciador de pacotes que o Runner não conhece. Instale a ferramenta pelo link do item e clique em **Verificar de novo**.

### “Falta uma ferramenta necessária.”

Confira os itens pendentes em **Ajustes**, no grupo da plataforma que você escolheu.

### “Não foi possível acessar o registro npm.”

Confira a conexão com a internet. Se o registro fica numa rede privada (da empresa, por VPN), conecte-se a ela. Se ele pede acesso, informe o token em **Download das dependências (npm)**.

### O download do Node é interrompido pela rede da empresa

O Runner retoma o download. Se a conexão continuar caindo, aparece “O download do Node não terminou: a conexão não abriu, caiu ou ficou lenta demais.”. Escolha uma saída:

1. Tentar em outra rede. Resultado esperado: **Instalar Node** conclui e **Verificar de novo** mostra o Node.
2. Usar um espelho da empresa. Se a TI mantém um espelho de `nodejs.org/dist` (servidor de artefatos interno), defina `NODEJS_ORG_MIRROR` (ou `NVM_NODEJS_ORG_MIRROR`) com a URL `https://…`, sem usuário e senha, e abra o Runner de novo. Resultado esperado: o Runner baixa pelo espelho.
   - O Runner confere o checksum com o `SHASUMS256.txt` de `nodejs.org`.
   - Se `nodejs.org` estiver bloqueado até para esse arquivo, defina também `MR_NODE_MIRROR_TRUST_CHECKSUMS=1`: o checksum passa a vir do espelho, então use só um espelho em que a empresa confia.
3. Instalar o Node pelo instalador oficial de `nodejs.org`, na versão que o projeto pede, e clicar em **Verificar de novo**. Resultado esperado: o Runner reconhece o Node instalado.

### “No lugar da ferramenta veio uma página ou uma recusa de acesso.”

O Runner pediu o arquivo e recebeu outra coisa. Quem fez isso é a rede em que você está (algumas empresas não deixam baixar instaladores, e o Wi-Fi de hotel pede login) ou o próprio site da ferramenta.

1. Tente em outra rede ou mais tarde. Resultado esperado: a instalação conclui.
2. Se a rede é da empresa, peça à TI para liberar o arquivo ou instalar a ferramenta e clique em **Verificar de novo**.

O Android Studio é opcional: os apps rodam sem ele.

### “Este computador não reconhece o certificado de segurança da conexão do download.”

Confira a data e a hora do computador. Se a rede é da empresa, peça à TI o certificado dela, instale no sistema e tente de novo.

### “O registro npm pede acesso. Informe o token em Ajustes.”

O download das dependências (npm) recusou o acesso sem token. Em **Ajustes**, abra **Download das dependências (npm)**, digite o token e clique em **Salvar token**.

### O registro npm usa um certificado desconhecido

A pendência em **Ajustes** diz qual certificado falta. Peça à TI para instalá-lo neste computador e clique em **Verificar de novo**.

### Pendência de rede ou firewall

No grupo **Rede e segurança**, use **Ver instruções**.

Veja também [Primeiros passos](primeiros-passos.md), [Rede e VPN](../rodar/rede-e-vpn.md) e [Resolver problemas](../problemas/problemas.md).
