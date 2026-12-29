# Resolver problemas

## Para que serve

**O que é:** o mapa dos problemas mais comuns. Quando algo dá errado, o Runner diz em que etapa falhou e uma mensagem com o que fazer. Aqui você acha a mensagem, a causa em uma frase e o caminho para resolver.

**Quando usar:** quando uma sessão falhou, quando a verificação em **Nova sessão** pediu algo, ou quando o app não abre no aparelho. Se outro guia já explica o assunto por inteiro, esta página mostra o resumo e o link.

## Antes de começar

Abra o Mobile Runner e tenha a mensagem à mão. Se a falha foi numa sessão, encontre-a em **Sessões**.

### Por onde começar

| O que aconteceu | Olhe primeiro |
| --- | --- |
| **Iniciar sessão** não avança | A lista **Verificações**, em **Nova sessão** |
| A sessão ficou em **Falhou** | A mensagem em vermelho e os logs de **Build**, em **Sessões** |
| O app abriu em branco | **Ver erros** |
| O aparelho não aparece | **Aparelho** em **Nova sessão** e a página **Agentes** |
| Nada baixa | **Ajustes** e [Rede e VPN](../rodar/rede-e-vpn.md) |
| O Claude não responde | A página **Agentes** ([Usar com o Claude](../claude/claude.md)) |

Uma mensagem de erro tem sempre a causa e o que fazer. Leia a frase inteira antes de procurar em outro lugar.

## Passos

1. Abra **Ajustes** e clique em **Verificar de novo**. Resultado esperado: o Runner mostra o estado das ferramentas, com os itens pendentes primeiro em cada grupo.
2. Leia os avisos do grupo da plataforma que você escolheu: **Para rodar no navegador**, **Para rodar no Android** ou **Rede e segurança**. Resultado esperado: você sabe o que instalar ou corrigir ([Ferramentas deste computador](../comecar/pre-requisitos.md)).
3. Em **Projetos**, abra o projeto e veja a aba **Visão geral**. Resultado esperado: o título diz **Pronto para rodar** ou o que falta.
4. Em **Nova sessão**, clique em **Iniciar sessão**. Resultado esperado: a lista **Verificações** mostra o que impede a sessão e como corrigir.
5. Se a sessão falhou, abra **Sessões**, selecione-a e leia a mensagem em vermelho. Resultado esperado: a primeira linha de erro nos logs de **Build** mostra a causa real; as seguintes costumam ser consequência.
6. Depois de corrigir, clique em **Iniciar novamente** na sessão anterior. Resultado esperado: uma nova verificação começa.

### Exemplo real

Você inicia `loja-web` no navegador e a sessão vai a **Falhou**, com "Não foi possível acessar o registro npm.":

- Abra **Sessões** e veja a mensagem em vermelho. Resultado esperado: ela diz a causa.
- Confira a internet e, se o registro fica numa rede privada (da empresa, por VPN), conecte-se a ela; depois clique em **Verificar de novo** em **Ajustes**. Resultado esperado: o item de **Download das dependências (npm)** sai das pendências.
- Clique em **Iniciar novamente**. Resultado esperado: a sessão passa a **Em execução**.

### O que você vê

- A mensagem em vermelho, abaixo da barra da sessão, com a causa.
- O botão **Ver erros**, que deixa só os erros nos logs.
- Um aviso de **Sem resposta do Runner há alguns segundos; tentando de novo.** significa que a tela não conseguiu ler o Runner três vezes seguidas. Não é falha da sessão: a tela continua tentando e o aviso some quando o Runner responde.

## Se der errado

### Rede e VPN

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "Não foi possível acessar o registro npm." | A internet, o proxy ou a rede privada do registro não chega ao registro de onde vêm as dependências. | Confira a conexão com a internet; se o registro fica numa rede privada (da empresa, por VPN), conecte-se a ela ([Rede e VPN](../rodar/rede-e-vpn.md)). |
| "O registro npm pede acesso. Informe o token em Ajustes." | O registro exige token. | Informe o token em **Ajustes**, em **Download das dependências (npm)**. |
| "Não foi possível buscar esta versão no servidor do repositório." | O servidor não foi alcançado: sem internet, VPN desligada ou servidor fora do ar. | Confira a internet e, se o repositório só abre na rede da empresa, a VPN; depois clique em **Verificar**. Se a branch já foi baixada antes, o Runner avisa "Não foi possível atualizar a branch do servidor… Vai rodar a última versão baixada: commit, de data e hora" e roda essa; se nunca foi baixada, bloqueia. |
| "O servidor do repositório recusou o login ou a permissão deste computador" | O servidor respondeu, mas recusou o login do Git deste computador. | Entre de novo no Git (ou peça acesso ao repositório) e clique em **Verificar**. |
| "Este computador não está em uma rede local (Wi-Fi ou cabo de rede) que o aparelho alcance" | O computador não tem endereço que o aparelho alcance. | Conecte o computador e o aparelho na mesma rede. |
<!--mac-->
| "O app não chegou a este computador pela rede" | O iPhone está em outra rede, ou o Wi-Fi não deixa os aparelhos conversarem. | Nada: o Runner muda para o túnel do iPhone e abre o app de novo sozinho. |
<!--/mac-->
| "O aparelho não está respondendo" | O cabo soltou ou o Wi-Fi caiu enquanto o Runner instalava ou abria o app. | Reconecte e deixe a tela desbloqueada: a sessão continua sozinha de onde parou. |
| "A VPN deste computador desvia a rede local, e não há outro caminho do aparelho até ele" | A VPN desvia a rede local. | Use outra rede e inicie de novo. |
<!--mac-->
| "Esta rede não traduz o endereço que o aparelho usa para chegar a este computador" | A rede do aparelho não resolve nomes públicos. | No iPhone o Runner muda para o túnel sozinho. Se o aviso continuar, use outra rede. |
<!--/mac-->

### Disco e espaço

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "O espaço em disco está acabando." | Pouco espaço livre. | Use **Liberar espaço** em **Ajustes** antes de iniciar outra sessão. |
| "Não há espaço suficiente para preparar a sessão." | O disco não comporta a sessão. | Libere espaço em **Ajustes** e apague sessões antigas em **Sessões**. |
| "Não há espaço em disco para compilar o app: são necessários pelo menos 3 GB livres." | A compilação precisa de 3 GB livres. | Libere espaço em **Ajustes** e rode de novo. |
| "O espaço em disco está abaixo de 5 GB" | A gravação de tela precisa de 5 GB livres. | Libere espaço e clique em **Gravar** de novo. |

### Android SDK, Java e emulador

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "Para instalar o Android SDK é preciso aceitar os termos de licença do Android." | Os termos do Google não foram aceitos. | Em **Ajustes**, clique em **Instalar Android SDK** e aceite os termos. |
| "O Android SDK precisa do Java. Instale o Java primeiro." | Falta o Java. | Clique em **Instalar Java** em **Ajustes**. |
| "Componentes do Android SDK que o projeto pede não puderam ser instalados. Confira a conexão e o espaço em disco e rode de novo." | O Gradle pediu uma plataforma ou build-tools que o seu SDK não tem e o Runner não conseguiu instalá-los (sem rede, sem espaço ou pasta do SDK sem permissão de escrita). | Confira a conexão, o espaço em disco e a permissão da pasta do SDK, e rode de novo. |
| "Android SDK encontrado. Falta atualizar as ferramentas de linha de comando." | O seu Android SDK (o do Android Studio, por exemplo) não tem as Command-line Tools, que o Runner usa para instalar o que o projeto pede. Não é um bloqueio. | Em **Ajustes**, clique em **Atualizar**. O Runner adiciona só essas ferramentas ao seu SDK, sem mexer no resto. Se preferir, instale **Android SDK Command-line Tools (latest)** pelo Android Studio. |
| "O Android SDK não foi encontrado neste computador." (durante a compilação) | O projeto não achou nenhum Android SDK. | Em **Ajustes**, clique em **Instalar Android SDK** e aceite os termos. |
| "Não foi possível gerar o aplicativo para o aparelho." seguido de **Causa:** | A compilação falhou por um motivo que o Runner não sabe consertar sozinho. Depois de **Causa:** vem a primeira razão que a própria ferramenta de compilação deu. | Corrija o que a causa diz no projeto. O restante da saída está nos registros da sessão. |
| "O aparelho virtual não tem o sistema instalado." | O emulador foi criado sem imagem. | Clique em **Instalar emulador Android** em **Ajustes**. |
| "O emulador ou simulador demorou demais para ficar pronto." | O emulador não terminou de iniciar. | Ligue o emulador uma vez pela ferramenta que o criou e tente de novo. |
| "O aparelho está bloqueado. Desbloqueie a tela para continuar." | O agente pediu uma ação com a tela bloqueada. | Desbloqueie a tela. O Runner espera e segue sozinho; se a espera do agente passou, peça de novo. |
| "O aparelho escolhido não está mais disponível." | O aparelho foi desconectado ou o emulador desligou. | Conecte-o ou ligue o emulador e escolha de novo. |

### Porta ocupada

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "A porta do servidor está ocupada." | Outro programa ou outra sessão usa a porta fixa do projeto. | Na verificação **Porta do servidor**, use **Parar sessão** ou **Encerrar processo**. Veja [Configurar o projeto](../projetos/arquivo-do-projeto.md). |
| "A porta do servidor já está encaminhada neste aparelho." | Outra sessão já usa a porta no mesmo aparelho. | Pare a outra sessão e tente de novo. |

### Token e acesso

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "O registro npm pede acesso. Informe o token em Ajustes." | O token não foi informado ou expirou. | Informe o token em **Ajustes**. O token fica no cofre do sistema. |

### O app não abre no aparelho

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "O aparelho recusou a instalação do app." | O aparelho está bloqueado, desconectado ou a política não deixa instalar. | Desbloqueie, confira o cabo e tente de novo. |
| "O Android não aprovou o app na verificação de segurança" | O Android não concluiu ou recusou a verificação do app. | Desligue a verificação de apps por USB nas **Opções do desenvolvedor** e tente de novo. Se o aparelho é gerenciado pela empresa, peça a liberação à TI. |
| "O app foi instalado, mas não abriu no aparelho." | O app foi instalado e não abriu. | Desbloqueie o aparelho, abra o app uma vez pela mão e tente de novo. |
| "O app fechou logo depois de abrir no aparelho." | O app caiu logo na abertura. | Abra o app pelo aparelho para ver o erro e confira os logs da sessão. |
| "A sessão parou antes de o app ficar pronto." | Uma etapa falhou antes da primeira tela. | Leia as linhas anteriores do log para ver em que etapa ela parou. |

### Espelhamento

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "Reconectando ao celular…" não sai da tela | O cabo soltou ou o celular saiu da rede. | Religue o cabo ou volte à mesma rede; o Runner reconecta sozinho. |
<!--mac-->
| O Android está no Wi-Fi e não aparece, no Mac | O macOS bloqueou a rede local do Runner. | Em **Ajustes do Sistema › Privacidade e Segurança › Rede Local**, deixe o Mobile Runner ligado e clique em **Procurar de novo**. |
| "Este iPhone usa um iOS anterior ao 17…" | Sem cabo, um iOS antigo não entrega a foto da tela ao computador. Ver a tela ao vivo continua funcionando. | Conecte o cabo para tirar a foto. |
| O iPhone fica em **Esperando o iPhone**, ou a lista diz **abre pelo Espelhar Tela do iPhone** | Ele tem iOS 26 ou mais antigo e está sem cabo, ou a tela direta não abriu agora: nesse caso só o próprio iPhone começa. | No iPhone, **Central de Controle**, **Espelhar Tela**, **Mobile Runner** ([passos](../acompanhar/espelhamento.md#ver-um-iphone-sem-cabo)). |
<!--/mac-->
| "Já há dois celulares espelhados, o máximo por enquanto." | Os dois lugares estão ocupados. | Clique no **X** ao lado do nome de um deles. |
| "Nenhum celular encontrado." | O computador não vê o celular. | Siga [Espelhar celulares](../acompanhar/espelhamento.md). |

### Projeto e versão

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "O Node que o projeto usa não está instalado." | O projeto pede uma versão de Node que falta. | Clique em **Instalar Node** em **Ajustes**. |
| "O projeto não informa uma versão do Node que o Runner reconheça." | Nenhum lugar do projeto declara a versão. | Declare `node` no arquivo do projeto ou crie um `.nvmrc`. |
| "Não foi possível instalar as dependências." | A instalação falhou; a causa está no log. | Selecione a sessão e leia a primeira falha em **Build**. |
| "O disco encheu durante a instalação das dependências e ela foi interrompida." | O espaço livre acabou no meio da instalação. | Em **Ajustes**, use **Liberar espaço** e rode de novo. |
| "O projeto mudou depois da verificação." | O arquivo do projeto ou a versão mudou depois da verificação. | Clique em **Iniciar sessão** de novo. |
| "O arquivo do projeto (.mobile-runner.json) é inválido." | O arquivo tem uma propriedade ou valor que o Runner não aceita. | Corrija a linha indicada ([Configurar o projeto](../projetos/arquivo-do-projeto.md)). |
| "Falta uma ferramenta necessária." | Uma ferramenta da plataforma não está instalada. | Instale o item indicado em **Ajustes**. |
| "O servidor do repositório recusou o login ou a permissão deste computador." | O Runner busca as versões como o `git fetch` do seu terminal, com o seu Git (credenciais do sistema, SSH, proxy). O servidor recusou esse login. | Rode `git fetch` na pasta do projeto no terminal: se pedir login, entre de novo ou peça acesso ao repositório, e clique em **Verificar**. As versões que já estão no computador continuam na lista. |
| "O servidor do repositório só aceita conexões de redes autorizadas" | O servidor respondeu que não aceita a rede deste computador. | Conecte-se à rede ou à VPN autorizada e clique em **Verificar**. As versões locais continuam na lista. |
| "Não foi possível concluir a operação." | Falha sem causa específica. | Tente de novo; se continuar, use **Salvar logs** em **Sessões** e envie o arquivo ao suporte. |

<!--mac-->
### Xcode e iPhone

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "Abra o Xcode, conclua a primeira execução e aceite os termos antes de tentar novamente." | O Xcode ainda não terminou a primeira execução. | Abra o Xcode, aceite os termos e verifique de novo. |
| "O Xcode não conseguiu listar os iPhones conectados." | O Xcode não enxerga o aparelho. | Confira o iPhone em Dispositivos e Simuladores no Xcode e tente de novo. |
| "Não foi possível gerar o app para iOS; confira os logs da sessão." | O Xcode não compilou o projeto. | Leia a primeira falha nos logs de **Build**. |
| "O iPhone não confia neste computador." | A conexão não foi autorizada. | Desbloqueie o aparelho e toque em **Confiar**. |
| "O iPhone não confia no desenvolvedor do app." | O perfil de desenvolvedor não foi confiado. | Em Ajustes, Geral, VPN e Gerenciamento de Dispositivo, escolha **Confiar**. |
<!--/mac-->

### O Runner parou

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "O Runner parou de responder e as sessões foram encerradas." | O núcleo do Runner parou. | Clique em **Reabrir o Runner** e inicie as sessões de novo. |
| "Há uma sessão em andamento." ao fechar | Você fechou o Runner com sessão rodando. | **Cancelar** mantém tudo; **Fechar e parar** encerra as sessões e o app que roda nelas. |
| "O Mobile Runner não abriu" | O Runner encontrou um problema antes de mostrar a janela. | Feche e abra de novo. Se continuar, reinstale: projetos e sessões ficam guardados. O motivo fica em `erros-inesperados.log`, na pasta de dados (`~/.mobile-runner`). |

### Relacionados

- [Ferramentas deste computador](../comecar/pre-requisitos.md): o que o Runner instala e o que você informa.
- [Rede e VPN](../rodar/rede-e-vpn.md): quando a rede da empresa importa.
- [Gerenciar sessões](../acompanhar/sessoes-e-aparelhos.md): logs, erros e como parar uma sessão.
- [Usar com o Claude](../claude/claude.md): o que fazer quando o Claude não acha o Runner.
<!--mac-->
- [Executar no iPhone e simulador](../rodar/iphone-e-simulator.md): o passo a passo no Mac.
<!--/mac-->
