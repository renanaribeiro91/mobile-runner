# Executar no Android

## Para que serve

**O que é:** rodar o projeto num emulador ou num aparelho Android. O emulador é um celular de mentira que funciona dentro do seu computador, e o aparelho é um celular de verdade ligado por cabo.

**Quando usar:** para ver o que o navegador não mostra: câmera, permissões, notificações e teclado.

O Runner prepara o código, compila o app, instala e abre. A compilação usa o Gradle, a ferramenta que monta apps Android, e a conversa com o aparelho usa o adb, a ferramenta do Android feita para isso. Você não digita nenhuma das duas.

Tudo o que o Runner assume nesse caminho está na tabela de [O que o Runner faz](o-que-o-runner-faz.md).

### Emulador ou aparelho de verdade

| | Emulador | Aparelho de verdade |
| --- | --- | --- |
| O que é | Celular virtual dentro do computador | Celular físico ligado por cabo |
| Quando escolher | Teste rápido, sem pegar o celular | Câmera real, desempenho real, política da empresa |
| Aparece em **Aparelho** como | "(liga sozinho)" ou "(conectado)" | "(conectado)", com o número de série |
| Caminho até o computador (Live Reload) | O `adb reverse` leva a porta do aparelho ao computador | O mesmo `adb reverse`, por cabo ou por depuração sem fio |
| Depende de Wi-Fi ou VPN | Não | Não |

## Antes de começar

- Projeto cadastrado com **Android** configurado para o ambiente ([Configurar o projeto](arquivo-do-projeto.md)). Se o Gradle tiver mais de um flavor, a variante do app Android como `dsv` ou `prd`, o arquivo precisa dizer qual usar.
- Em **Ajustes**, o grupo **Para rodar no Android** em ordem: Java, Android SDK, conexão com o aparelho e emulador. O Runner instala o que faltar ([Ferramentas deste computador](pre-requisitos.md)).
- Para um aparelho de verdade: a depuração USB ligada, o cabo conectado e a conexão autorizada na tela do aparelho. Depuração USB é uma opção das Opções do desenvolvedor do Android que deixa o computador conversar com o celular.
- Os valores das variáveis do ambiente ([Escolher ambiente](ambientes.md)).
- Para atualizar o app ao salvar arquivos, o **Navegador** configurado no ambiente ([Live Reload](live-reload.md)).

### Liberar o celular neste computador

Só na primeira vez. As telas variam por marca. Em geral:

1. Abra **Configurações › Sobre o telefone** e toque sete vezes em **Número da versão**. Em alguns celulares, como os Samsung, ele fica em **Informações do software**. Resultado esperado: aparecem as **Opções do desenvolvedor**, no fim de **Configurações** ou dentro de **Sistema**. Isso só mostra o menu: ainda falta ligar uma das opções abaixo.
2. **Com cabo:** nas Opções do desenvolvedor, ligue **Depuração USB**. Conecte o celular direto no computador, sem adaptador, com um cabo que passe dados; quando ele perguntar, marque a caixinha **Sempre permitir** e só depois toque em **Permitir**. Sem a caixinha, a liberação vale só enquanto o cabo está ligado. Se a pergunta não aparecer com a caixinha, toque em **Revogar autorizações de depuração USB**, nas Opções do desenvolvedor, e conecte de novo. No Samsung, se a opção estiver cinza, desligue antes **Bloqueador automático**, em **Configurações › Segurança e privacidade**. Resultado esperado: o celular aparece na lista do Runner.
3. **Para usar depois sem cabo, no Android 11 ou mais novo:** com **Sempre permitir** marcado, ligue **Depuração por Wi-Fi** e tire o cabo. Resultado esperado: o celular volta à lista pelo Wi-Fi em alguns segundos, sem código.
4. **Sem nenhum cabo, no Android 11 ou mais novo:** com o celular no mesmo Wi-Fi do computador, ligue **Depuração por Wi-Fi** (em alguns, **Depuração sem fio**), toque no nome dela, não na chave, e em **Parear dispositivo com código**. No Runner, abra **Meu celular Android não aparece**, abaixo do campo **Aparelho**, ou **Preparar um Android**, no **Espelhamento**, digite os seis números e clique em **Conectar**. Resultado esperado: aparece **Pronto**, e o celular entra na lista.

A página **Agentes** mostra o estado desse passo para cada Android conectado ([Usar com o Claude](claude.md)).

## Passos

### Escolher o aparelho

1. Em **Nova sessão**, escolha o **Projeto**, em **Plataforma** **Android**, o que você quer fazer e, em **Detalhes**, o **Ambiente**. Com **Testar uma branch**, escolha também a **Branch ou tag**. Resultado esperado: o campo **Aparelho** aparece.
2. Abra o campo **Aparelho**. Resultado esperado: a lista mostra os aparelhos ligados com "(conectado)", os emuladores desligados com "(liga sozinho)" e os emuladores sem o sistema instalado com "(emulador não instalado)", que não podem ser escolhidos. O Runner só lista o que detecta: um celular que ainda não liberou este computador não aparece como conectado; **Meu celular Android não aparece**, abaixo do campo, mostra os passos. Nesse último caso aparece, abaixo, o botão para instalar o emulador.
3. Escolha um item ou deixe **Automático**; com vários aparelhos usáveis, a opção diz qual vai usar, como **Automático (Pixel 8)**. Resultado esperado: o Runner usa o primeiro aparelho já ligado, seja emulador ou celular, e, se nenhum estiver ligado, liga o primeiro emulador da lista. Com um celular conectado, ele pode ser o escolhido sem você pedir: para usar o emulador, escolha-o pelo nome.
4. Se o aparelho tem perfil de trabalho, escolha em **Instalar no perfil**: **Trabalho** ou **Pessoal**. O perfil de trabalho é o espaço do celular da empresa onde ficam os apps corporativos; **Pessoal** já vem marcado, como no Android Studio, e o app só vai para o de trabalho quando você escolhe. Resultado esperado: o Runner instala no perfil escolhido, e a sessão mostra em **Perfil do app** onde o app foi instalado. Se o perfil de trabalho recusar a instalação, o app vai para o perfil pessoal e é adicionado ao de trabalho.
5. Clique em **Iniciar sessão** e resolva as pendências da lista **Verificações**, se aparecerem. Resultado esperado: a sessão começa e aparece em **Sessões**.

### Criar um emulador com o modelo e o tamanho que você quer

1. Em **Aparelho**, clique em **Criar aparelho**. Resultado esperado: abre uma janela com **Modelo**, agrupado em Pixel, Tablets, Dobráveis e Genéricos, do mais novo ao mais antigo, e **Sistema**, com os Androids já instalados no computador.
2. Escolha o modelo e o sistema e clique em **Criar aparelho**. Resultado esperado: o aparelho aparece na lista, já escolhido, com o nome `mobile-runner-` mais o modelo e o nível do Android, e liga sozinho quando a sessão precisar.
3. Se nenhum Android estiver instalado, a janela diz isso e oferece **Instalar emulador Android**; depois de instalar, clique em **Verificar de novo**. Resultado esperado: os modelos e sistemas aparecem.
4. Para apagar um aparelho que o Runner criou, escolha-o em **Aparelho** e clique em **Apagar aparelho**; confirme. Resultado esperado: ele some da lista. O botão só aparece nos aparelhos criados pelo Runner e fica desabilitado enquanto o emulador está ligado; os seus emuladores nunca são apagados.

### No emulador

1. Em **Ajustes**, instale o que falta no grupo **Para rodar no Android**. Resultado esperado: os itens saem das pendências e o aparelho virtual `mobile-runner-<api>` é criado, em que `<api>` é a versão do Android.
2. Siga os passos da seção Escolher o aparelho, deste guia, com um emulador. Resultado esperado: em **Sessões**, o Runner liga o emulador, se estiver desligado, e espera ele terminar de iniciar, por até 4 minutos.
3. Acompanhe os logs de **Build**. Resultado esperado: o Runner compila com o Gradle, e a primeira compilação demora mais. Na sessão seguinte do mesmo projeto, com o mesmo código nativo, o Runner reaproveita o app já compilado e escreve no log "App nativo igual ao da sessão anterior: reaproveitado"; se o código nativo mudou, escreve "Código nativo mudou: compilando". Depois instala o app e o abre, e o estado mostra **Aberto no** seguido do nome do aparelho.
4. Veja o app no painel do aparelho. Resultado esperado: a tela do emulador aparece ao lado dos logs ([Acompanhar o aparelho ao vivo](ver-aparelho-no-runner.md)).

O emulador não abre janela própria: a tela dele aparece no painel da sessão. Quando a sessão para, o Runner o desliga, se foi ele quem o ligou e nenhuma outra sessão o usa; um emulador que você já tinha ligado continua ligado. Para desligar um emulador a qualquer hora, use **Mais ações**, **Desligar o emulador**.

Para ver o emulador numa janela própria, clique em **Abrir fora do Runner**, entre as teclas do aparelho. O Android não consegue mostrar a janela de um emulador que já está ligado sem ela (se ele já tem janela própria, o Runner só avisa), então o Runner pergunta antes: “O emulador vai reiniciar com janela; a sessão reinstala o app.” Confirme em **Reiniciar com janela**. Resultado esperado: o emulador desliga, liga de novo com janela, o app é instalado e aberto outra vez, e a imagem volta ao painel da sessão; a janela do emulador fica aberta ao lado.

### No aparelho de verdade

1. Conecte o aparelho por cabo e aceite a autorização na tela dele. Resultado esperado: em **Nova sessão**, o aparelho aparece em **Aparelho** com "(conectado)", identificado pelo número de série dele.
2. Siga os passos da seção Escolher o aparelho, deste guia, com esse aparelho. Resultado esperado: o Runner compila e instala por cabo.
3. Se a tela do aparelho estiver bloqueada, desbloqueie. Resultado esperado: o log avisa “Desbloqueie a tela: o app abre assim que desbloquear.” e a sessão espera. Sem PIN, o Runner destrava o aparelho sozinho. Com PIN, ele espera você por até 5 minutos.

Com **Desenvolver**, o aparelho em cabo alcança o servidor do seu computador pelo próprio cabo (`adb reverse`), sem depender da Wi-Fi nem da VPN. Um celular ligado por Wi-Fi, sem fio, é tratado como aparelho de rede: veja [Rede e VPN](rede-e-vpn.md).

### Compilar como no seu terminal

O Runner compila com o que o seu terminal usa: lê uma vez as variáveis do seu perfil (`ANDROID_HOME`, `JAVA_HOME`, `GRADLE_USER_HOME`, `GRADLE_OPTS` e o `PATH`, de `~/.zshrc` ou `~/.bash_profile`) para completar o ambiente do app, e o que o app já recebeu do sistema vence. Os arquivos que o projeto mantém fora do Git e que a compilação lê (`android/local.properties`, `google-services.json`, `keystore.properties` e chaves `.jks`/`.keystore`, `GoogleService-Info.plist`) vão da sua pasta para a cópia da sessão, sem trocar o que já estiver versionado; o Runner só os usa na compilação e esconde os valores deles nos logs. O SDK de `sdk.dir` do `local.properties` é o que a compilação usa; se ele apontar para uma pasta que não existe neste computador, o Runner troca pelo SDK daqui, só na cópia da sessão. O Gradle roda sem a variável `CI`, como no seu terminal; os passos do projeto seguem com ela. O app do Dock não lê o perfil do terminal de graça: se o perfil demorar mais de 20 segundos, o Runner segue com o ambiente que tem e a primeira compilação mostra a causa.

O Runner completa o ambiente sem trocar o Node, o JDK nem o SDK que você escolheu para o projeto. O id do app vem do app que o Gradle gerou, com flavor e sufixo.

### Console e rede do app

Com o app aberto, o Runner registra o console, os erros e as requisições do app, com cabeçalhos e conteúdo, até a sessão parar. Eles aparecem nos logs, nas origens **App** e **Rede**. Esse registro é completo e sem máscara, de propósito: assim você vê exatamente o que o app enviou. Se o app reiniciar, o registro volta sozinho.

No app de desenvolvimento, a depuração da WebView fica ligada só na cópia que a sessão compila (Live Reload e Testar uma branch), e o log avisa.

### Sem aparelho

Sem aparelho disponível, o resultado depende do que você quer fazer:

- **Testar uma branch** e **Desenvolver**: o plano bloqueia com “Nenhum aparelho disponível”, com o que fazer: ligar um emulador ou conectar o aparelho, porque o app precisa saber de qual aparelho vai buscar a página.
- Gerar o arquivo não é abri-lo: use **Mais ações**, **Mostrar o app na pasta**, para encontrar o arquivo.

### O que você vê

- Em **Sessões**, o estado **Iniciando** e depois **Aberto no** seguido do nome do aparelho.
- O painel do aparelho com o selo **Ao vivo**, ao lado dos logs.
- Em **Desenvolver**, o selo **Live Reload** ao lado do estado.

### Exemplo real

Projeto `loja-web`, ambiente `homologacao`, o Android configurado no arquivo com o `flavor` `hml`:

- Em **Nova sessão**, escolha **Android** em **Plataforma** e deixe **Aparelho** em **Automático**. Resultado esperado: se nenhum aparelho estiver ligado, o Runner liga o primeiro emulador da lista.
- Clique em **Iniciar sessão**. Resultado esperado: em **Sessões**, o estado vai de **Iniciando** para **Aberto no** seguido do nome do emulador. A primeira compilação demora; as seguintes reaproveitam o app.
- Acompanhe o painel do aparelho ao lado dos logs ([Acompanhar o aparelho ao vivo](ver-aparelho-no-runner.md)).
- Para repetir no celular de verdade, conecte o cabo, aceite a autorização e escolha o celular em **Aparelho**, pelo número de série.

## Se der errado

### “As licenças do Android SDK não foram aceitas”

Em **Ajustes**, clique em **Instalar Android SDK** e aceite os termos em **Aceitar e instalar**. Se você já tem o Android SDK do Android Studio, o Runner o usa: plataformas e build-tools que o projeto pedir ele instala no meio da compilação, e se faltarem as Command-line Tools, **Ajustes** mostra um aviso com o botão **Atualizar**.

### “O Android pede uma versão do Java que não está instalada.”

Clique em **Instalar Java** em **Ajustes**.

### “Não foi possível gerar o app para Android; confira os logs da sessão.”

Selecione a sessão e procure a primeira falha nos logs de **Build**. As falhas seguintes costumam ser consequência dela. Se o Runner não consegue reparar sozinho, a mensagem principal traz a causa que o Gradle deu.

### “Escolha o flavor deste ambiente no arquivo do projeto (.mobile-runner.json)”

Declare o `flavor` do Android no ambiente, no [arquivo do projeto](arquivo-do-projeto.md).

### “Falta uma ferramenta necessária.”

Confira **Ajustes** e instale ou configure o item indicado.

### “O aparelho escolhido não está mais disponível.”

O aparelho foi desconectado ou o emulador desligou depois que você o escolheu. Conecte-o ou ligue-o e escolha de novo.

### “O aparelho não está pronto para receber o app.”

Confira o cabo e a autorização de depuração na tela do aparelho. Enquanto você não aceitar, o aparelho nem aparece na lista.

### O app não abre no aparelho de verdade

Se aparecer “O aparelho não está respondendo”, veja [Rede e VPN](rede-e-vpn.md). Se o aparelho recusar a instalação por política da empresa, ou o Android recusar o app na verificação de segurança, peça liberação à TI.

### “O app fechou logo depois de abrir no aparelho.”

Abra o app pelo aparelho para ver o erro e confira os logs da sessão.

### “O perfil de trabalho está pausado.”

Ative o perfil de trabalho no aparelho e inicie de novo, ou escolha **Pessoal** em **Instalar no perfil**. Esse aviso só aparece com a mensagem exata do Android; outro erro de instalação mostra a causa dele.

### O aparelho continua bloqueado

A sessão continua esperando, sem erro. Desbloqueie a tela e o app abre sozinho, ou clique em **Parar** para encerrar.

### “O emulador ou simulador demorou demais para ficar pronto.”

Ligue o emulador uma vez pelo Android Studio e tente de novo.

### Relacionados

- [Live Reload e Branch](live-reload.md): o que fica no aparelho em cada modo.
- [Instalar o app no aparelho](instalar-no-aparelho.md): instalar sem abrir sessão.
- [Resolver problemas](problemas.md): a tabela de mensagens e causas.
