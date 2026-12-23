# Usar com o Claude

## Para que serve

**O que é:** a ponte que deixa o Claude Code operar o Mobile Runner: rodar sessões, ler logs e requisições, usar o aparelho e juntar provas.

**Quando usar:** quando você quer pedir em palavras o que faria com vários cliques, ou quando um bug precisa de evidências prontas para o ticket.

O Claude Code é um assistente que trabalha no seu computador. Você conversa com ele em português, do jeito que falaria com um colega, e ele usa o Runner por você. Não precisa decorar nenhum nome de ferramenta: os nomes que aparecem neste guia estão aí para você entender o que o agente faz, não para digitar.

Ele pode:

- conferir e instalar o que falta no computador;
- escolher projeto, versão, ambiente e aparelho, ligar o emulador e iniciar a sessão;
- instalar o app, usar a tela e ler console e rede com filtros;
- inspecionar o que o app guarda e como ele se comporta;
- capturar, gravar vídeo e juntar as provas para um ticket.

### Palavras deste guia

| Palavra | O que significa |
| --- | --- |
| **MCP** | Model Context Protocol: o jeito padrão de o Claude Code usar ferramentas de outros programas. |
| **Ferramenta** | Uma ação que o agente pede ao Runner, como `session_run` ou `device_act`. |
| **Sessão** | Uma execução do projeto no Runner ([Primeiros passos](primeiros-passos.md)). |
| **Requisição** | Um pedido do app a um servidor. O Runner registra todas. |
| **Evidência** | A pasta com resumo, logs, capturas e vídeos de uma sessão, pronta para o ticket. |
| **Live Reload** | O app do aparelho atualiza a cada arquivo salvo ([Live Reload e Branch](live-reload.md)). Vale quando você não diz uma branch. Com uma branch, o app do aparelho também carrega as telas pelo Runner, mas sem recarga. |

### Como a conexão funciona

O Runner traz um servidor MCP.

![Como o agente usa o Runner pelo MCP: o agente fala com o servidor MCP, que fala com o núcleo](img/runner-claude-mcp.svg)

- Ao clicar em **Conectar**, o Runner registra no Claude Code um servidor chamado `mobile-runner`, no escopo do seu usuário, ou seja, para todas as suas conversas.
- Quando o agente precisa, ele inicia esse servidor, e o servidor pede tudo ao Mobile Runner. O aplicativo continua sendo quem prepara, executa e guarda as sessões.

Se o Runner estiver fechado, o agente o abre sozinho em segundo plano, espera até 30 segundos e repete o pedido, sem você precisar fazer nada. Só se o aplicativo não estiver instalado, ou não abrir a tempo, o agente recebe uma mensagem dizendo o que fazer.

A conexão é feita uma vez por computador e acompanha cada atualização do Runner sozinha:

- o comando registrado no agente nunca muda, e ao abrir o Runner uma conexão antiga é refeita;
- o servidor também diz ao agente como transformar um pedido em sessão (achar o projeto, planejar, resolver pendências, iniciar, observar, provar), sem depender de outras ferramentas;
- as sessões que o agente inicia aparecem em **Sessões**, e você acompanha ou para qualquer uma, como se fossem suas.

### A tela Agentes

**Agentes** é a tela do menu lateral onde você liga o agente ao Runner. Abaixo do título, o texto diz “Ligue o Claude Code ao Mobile Runner para ele rodar, ver e mexer nos seus apps por você. Deixe o Runner aberto enquanto o agente trabalha.” A tela tem quatro passos (detalhados mais abaixo); os dois primeiros são estes.

**1. A linha Claude Code.** Mostra o estado da conexão e o botão que cabe a ele:

| Estado | Quer dizer | Botão |
| --- | --- | --- |
| **Não instalado** | O Claude Code não está neste computador. | O link **Ver como instalar** |
| **Não conectado** | O Claude Code existe, mas ainda não conhece o Runner. | **Conectar** (mostra **Conectando…** enquanto trabalha) |
| **Conectado** | O agente já usa o Runner. | **Desconectar** |
| **Desatualizado** | A conexão aponta para uma pasta de dados antiga. | **Atualizar conexão** (mostra **Atualizando…**) |
| **Não conferido** | O Claude Code demorou demais para responder; o Runner não sabe se está conectado e confere de novo sozinho. | Nenhum |

**Runner Copiloto (opcional).** Um plugin com sete habilidades que ensinam o agente a investigar, validar, depurar, corrigir e juntar evidências, sempre com prova. **Instalar** e **Remover** cuidam de tudo, e o Runner mantém a versão em dia sozinho. Depois de instalar, abra uma conversa nova no Claude Code. O que pedir e como cada habilidade responde está em [Habilidades do Copiloto](copiloto.md).

Enquanto a tela carrega, ela diz “Verificando o agente…”. Depois ela aparece inteira, de uma vez, com um resumo (**Tudo pronto para o agente**, **Falta 1 item** ou **Faltam N itens** citando o que falta e onde, ou **Acessos não conferidos** quando a leitura dos acessos falha, sem nunca dar a tela por pronta) e quatro passos fixos, nesta ordem. Nada some nem aparece conforme o estado: só o selo, o texto e a ação mudam no lugar. A tela confere sozinha a cada poucos segundos enquanto está visível e para quando a aba fica oculta.

**1. Conectar o Claude Code.** Estado (**Não instalado** com o link **Ver como instalar**, **Não conectado** com **Conectar**, **Desatualizado** com **Atualizar conexão**, **Conectado** com **Desconectar**). **Em uso** troca o selo enquanto uma chamada do agente estiver em andamento ou tiver terminado há menos de 10 segundos; conexão aberta e a conferência do Copiloto não contam. O Runner avisa a tela quando o uso começa e quando termina, sem consulta repetida. Se a ação falha, a mensagem aparece em linha abaixo do passo e o estado anterior continua visível.

**2. Runner Copiloto (opcional).** O agente Runner Copiloto e as 7 habilidades (operar, investigar, validar, depurar, corrigir, cumprir uma spec e montar as evidências) ficam sempre listados, com a frase de cada uma. Só o selo e o botão mudam: **Não instalado** com **Instalar**, **Instalado** com **Remover**, **Atualizando…**, ou **Indisponível** sem botão e a frase “Precisa do Claude Code instalado.”.

**3. Acessos no Mac e nos aparelhos.** Um grupo pelo computador e por celular conectado, com todos os itens que o Runner sabe conferir, sempre à vista: **Liberado**, **Falta liberar** (com **Como liberar** em passos e, quando o Runner faz sozinho, o botão **Liberar**) ou **Não conferido** (o que o aparelho ainda não informou). Sem aparelho conectado aparece o grupo “Nenhum celular conectado” com a orientação para ligar um por cabo ou abrir um aparelho virtual.

**4. Controle do aparelho pelo agente.** É o que deixa o agente ler a tela do aparelho, tocar, digitar, rolar e tirar print. Logs, rede e inspetor funcionam sem ele. O que é preciso depende de onde o app roda:

| Onde o app roda | Precisa do automatizador? | Como funciona |
| --- | --- | --- |
| **Navegador** | Não, e não há chave. | O agente usa a própria janela da sessão. |
| **Android** | Não. Nenhum app é instalado para isso. | O Runner controla pela depuração USB, sem aparecer na tela. O seu toque pela sessão funciona sempre; a chave só permite ou bloqueia o agente. |
<!--mac-->
| **iPhone e Simulador** | Sim. | O automatizador é um app que o Runner abre no aparelho e que aparece na tela enquanto está ligado. Desligado, a sessão não abre nada do Runner no aparelho e a tela dela fica só para ver. A página [Espelhamento](espelhamento.md) também usa o automatizador para mostrar um iPhone e tem a chave dela; sem escolha ali, vale a chave geral. O automatizador sai da frente assim que a imagem abre. |
<!--/mac-->

A chave **Ligar em todas** (padrão desligada) decide quando o controle liga:

- **Desligada:** liga sozinho na primeira vez que o agente olhar ou mexer na tela da sessão.
- **Ligada:** liga na hora nas sessões abertas e já nasce ligado nas próximas. Desligar de novo também vale na hora.
- **Numa sessão só:** use a chave **Controle pelo agente** dentro dela. O que você escolhe ali vale mais que a chave geral.
<!--mac-->

O automatizador do iPhone e do Simulador sai do aparelho sozinho cerca de 20 segundos depois que a última sessão que o usa termina; rodar de novo antes disso aproveita o que já está aberto. Desligar a chave tira na hora. Ele só continua enquanto outra sessão no mesmo aparelho precisar dele, ou enquanto o app de um iPhone de verdade falar com o computador por meio dele.
<!--/mac-->

<!--mac-->
No Mac, **Neste Mac** traz **Ferramentas de desenvolvedor** só com o Xcode instalado (botão **Liberar**: sem isso, o Mac pede sua senha toda vez que o Runner abre o controle do iPhone ou do Simulador). Com um iPhone de verdade conectado e sem equipe de assinatura Apple (o Runner a escolhe sozinho quando existe), traz também **Gravação de Tela** (Ajustes do Sistema › Privacidade e Segurança › Gravação do Áudio do Sistema e da Tela; sem equipe de assinatura, o Runner vê e toca no iPhone pelo Espelhamento do iPhone, que precisa desta permissão; o botão **Abrir ajuste** abre essa tela, e, se o Mobile Runner já aparece ligado de uma versão anterior, remova-o da lista e adicione de novo uma vez). Cada iPhone conectado traz **Confiar neste computador**, **Modo Desenvolvedor** (Ajustes › Privacidade e Segurança; falta só quando o iPhone diz que está desligado) e **Automação de Interface** (Ajustes › Desenvolvedor; falta só quando o iPhone pediu o código ao abrir o controle da tela, e antes disso fica **Não conferido**).
<!--/mac-->

Cada Android traz **Depuração USB** (em qualquer computador). Fora do Mac não há ajustes de computador: a tela mostra só os Androids conectados.

### O que pedir

- [O que pedir ao Claude](claude-ferramentas.md): cada ação que o agente sabe fazer, com exemplos de pedidos.
- [Receitas com o Claude](claude-receitas.md): pedidos prontos para copiar, do bug ao ticket.
- [Habilidades do Copiloto](copiloto.md): investigar, validar, depurar e corrigir com método.

### Controle pelo agente

Cada sessão com aparelho tem a chave **Controle pelo agente**, que mostra o estado real: **Automático** (liga sozinho quando o agente olhar ou mexer na tela), **Preparando…**, **Ligado**, **Desligado** (você a desligou nesta sessão) ou **Indisponível** (o motivo vem no texto abaixo da chave). O ⓘ ao lado explica o estado e como o controle funciona naquele aparelho. No fim da mesma linha, **Agente nesta sessão** diz **Agindo** ou **Parado**, na hora em que muda. No Android, desligado, o agente não age nesta sessão; seu toque continua funcionando sempre. A sessão nasce com o controle desligado e a primeira vez que o agente usar `device_observe`, `device_act` ou `device_wait` a chave liga sozinha, a menos que você tenha desligado a chave daquela sessão; então o agente recebe uma linha dizendo que o controle está desligado e pedindo para você ligá-la. O print guardado da sessão (`session_screenshot`) segue disponível sem o controle. A chave geral, **Ligar em todas**, fica na aba **Agentes**; a da sessão vale só para aquela sessão.
<!--mac-->

No iPhone e no Simulador, ligado, o agente pode agir e você pode tocar por aqui; desligado, nada do Runner roda no aparelho e o agente não age. O Simulador desligado mostra a tela só para ver, e tocar nela avisa “No iPhone, o toque por aqui usa o controle do aparelho: ligue Controle pelo agente nesta sessão — ou use a janela do Simulador.” O iPhone de verdade desligado não espelha: o painel diz “Controle desligado: use o app no próprio iPhone. Ligue Controle pelo agente para ver e tocar por aqui.” No iPhone de verdade, o print pedido pelo agente é uma ação dele: liga o controle e usa a imagem do controle; com a chave da sessão desligada por você, a resposta é a mensagem de controle desligado. O botão **Capturar a tela** no iPhone de verdade com a chave desligada não liga o controle: diz “Ligue Controle pelo agente para capturar a tela do iPhone por aqui.” No iPhone de verdade com a chave ligada e equipe de assinatura, a tela espera o controle abrir (na primeira vez neste Mac pode levar alguns minutos) e passa ao dele; o Espelhamento só entra sem equipe de assinatura. No Simulador a captura funciona sem o controle. Com a chave de todas desligada, no iPhone e no Simulador nada do Runner roda no aparelho até o controle ligar.
<!--/mac-->

<!--mac-->
No Mac, o agente controla também o Simulator do iPhone e o iPhone de verdade.

**Simulador**

- Capturar e gravar funcionam, e `device_observe`, `device_act`, `device_app` e `device_environment` controlam o Simulador.
- A árvore nativa vem do WebDriverAgent, e a página da WebView entra dentro do elemento `webview`, como no Android.
- Texto com acento, ideograma e emoji entram inteiros pelo teclado. Um gesto num elemento da página é o toque nativo no lugar dele.
- Em paisagem, as posições seguem a tela girada, não a captura do Simulador, que vem sem girar.
- `device_app` instala um `.app` e não limpa dados (o Simulador não tem comando para isso). `device_environment` também muda o tamanho do texto e a barra de status.
- Localização, permissões, tamanho do texto, barra de status, notificação, endereço e ciclo do app usam o `simctl`. Rede, tamanho da tela e biometria dizem que o Simulador não tem comando para isso.
- Botão voltar, apps recentes e volume não existem no Simulador (o agente só aperta início).
- O Runner compila uma vez, sem assinatura, o agente WebDriverAgent (fixado em um pacote npm conferido por SHA-512), guarda-o na pasta de dados do Runner, nunca no checkout do app, abre-o só em loopback com a sessão e o fecha cerca de 20 segundos depois que a última sessão naquele aparelho termina.
- Na primeira vez a compilação leva alguns minutos e `device_capabilities` mostra o estado `preparing`; se passar de 1 minuto, vira `failed` com o motivo e `retry` tenta de novo. Sem Xcode ou com falha de compilação, a sessão roda e as ferramentas dizem o motivo.

**iPhone de verdade**

- O Runner assina o mesmo agente com o time de desenvolvedor das contas do seu Xcode (lido dos certificados do chaveiro; nenhuma senha é pedida nem guardada), instala-o no aparelho e o fecha ao parar.
- Ele alcança o agente pelo cabo USB (usbmuxd) quando o aparelho está ligado e, sem cabo, pela rede Wi-Fi do Mac, pelo nome que o iPhone anuncia (`<nome>.local`), na porta 8100. Só quando nenhum dos dois acha o aparelho a sessão pede o cabo ou o mesmo Wi-Fi.
- O modo `wda` de `device_capabilities` tem observar, tocar, digitar, rolar, volume, captura e a mesma fusão da WebView.
- O aparelho precisa estar desbloqueado, com o Modo de Desenvolvimento ligado e com a confiança no seu perfil de desenvolvedor (Ajustes > Geral > VPN e Gerenciamento de Dispositivo). Cada falta vira uma mensagem com o que fazer no iPhone.
- `device_app` abre, fecha, instala `.ipa` ou `.app`, desinstala (com aprovação), lista e vê o estado. Localização, permissões, rede, tema, notificação e barra de status dizem que o iPhone não tem comando para isso.

Sem equipe de assinatura

- Sem conta no Xcode, ou com a assinatura recusada, a sessão passa ao modo `mirroring`.
- O Runner lê a janela do app iPhone Mirroring do macOS por OCR (só caixas de texto, sem papéis nem árvore do app) e age com mouse e teclado públicos do macOS.
- A janela precisa estar aberta e visível, o iPhone desbloqueado, e o Mobile Runner precisa das permissões Gravação de Tela e Acessibilidade.
- Nesse modo cada operação sai como limitada com o motivo, acento e símbolo não têm garantia, a página da WebView não entra na árvore, e voltar, volume, endereço e girar a tela não existem. `device_capabilities` mostra o modo e por que o agente não foi usado.
<!--/mac-->

No Android, `device_observe` e `device_act` bastam para ver, tocar e digitar. Texto com acento só entra em campo da página (WebView); um campo nativo recusa o acento com o motivo.

### O que você vê quando o agente age

- Em **Logs**, o botão **Agentes** deixa só o que o agente fez: cada ação que muda algo, em português, como `Tocou em "Entrar"`. A linha marca **falhou** quando não deu certo, e, ao abrir, mostra **Deu certo** ou **Não deu certo** com a duração. Toque e digitação seus na tela do aparelho não entram. O texto que o agente digita nunca aparece nessa linha.
- Na imagem do aparelho, o ponto ou o elemento que o agente tocou ganha um contorno por cerca de 1 segundo.
- Para desinstalar, limpar dados, restaurar permissões, aceitar as licenças do Android SDK, liberar espaço, excluir sessões, encerrar o programa de uma porta, tirar um projeto, salvar a configuração, atualizar o Runner ou compartilhar uma sessão, o Runner abre um diálogo com o que será feito e onde, e os botões **Permitir** e **Cancelar**. Nada roda antes do seu **Permitir**, e o agente não tem como responder ao diálogo por conta própria: se você cancela, ele não apaga, instala nem muda nada.
<!--mac-->
- No iPhone, uma linha sob a barra da sessão diz quando o controle está sendo preparado (na primeira vez leva alguns minutos), quando está limitado, quando usa o iPhone Mirroring (só toca e lê o texto da tela) e, no iPhone de verdade, que o agente aceita comandos de quem estiver na mesma rede Wi-Fi, sem senha, enquanto o controle está ativo. Sem nada a avisar, a linha não aparece. Com mais de uma equipe de assinatura no Mac, **Ajustes** deixa escolher a que o Runner usa para o iPhone.
- O agente de controle do iPhone para quando a sessão acaba, falha ou o Runner fecha. No aparelho ele aceita comandos de quem alcançar a porta dele, por isso o Runner avisa sempre enquanto o controle do iPhone de verdade está ativo, com cabo ou sem.
<!--/mac-->

### O que o agente não faz

- Decidir o que é seu. Informar valores de variáveis, token e certificado, mudar os **Ajustes** (registro npm, certificado, hosts permitidos) e conectar ou liberar o próprio Claude ficam só com você, em telas do Runner. O que apaga ou muda a máquina (liberar espaço, excluir sessões, encerrar o programa de uma porta, tirar um projeto, salvar a configuração, atualizar o Runner, compartilhar uma sessão) o agente pede e você libera no diálogo. Quando um passo do agente para num deles, a ferramenta diz qual.
- Ler seus segredos. Nenhuma ferramenta entrega os valores das variáveis nem o token do registro npm. Os logs do Runner e do build saem com segredos mascarados.
- Esconder os dados do app em teste. O console do app e as requisições dele vêm completos, sem máscara, e podem conter tokens, cookies e até a senha que o app enviou num login. O mesmo vale para `logs.md` e para as requisições dentro da pasta de evidências. Revise antes de compartilhar.
- Digitar em telas do sistema, como a senha do próprio aparelho. Essa o agente pede para você digitar.
- Pular a verificação. Para iniciar, o agente chama antes `session_plan`. Sem o `planDigest` atual, o início é recusado.
- Alterar o projeto. O agente roda e observa. Ele não edita a pasta do projeto, não troca endereços (localhost, IP) nem mexe no `.mobile-runner.json` pelo Runner.

## Antes de começar

- O Claude Code instalado no computador. Se não estiver, a página **Agentes** mostra **Não instalado** e o link **Ver como instalar**.
- O Mobile Runner instalado pelo `scripts/install.sh`. Ele não precisa estar aberto: o agente o abre quando precisar, mas é bom deixá-lo aberto enquanto o agente trabalha.
- Projetos cadastrados e variáveis preenchidas ([Cadastrar projeto](cadastrar-projeto.md) e [Escolher ambiente](ambientes.md)). O agente usa o que já está configurado.
- Para aparelho de verdade, a depuração USB ligada e autorizada ([Executar no Android](android.md)).

## Passos

### Conectar o agente

1. Abra **Agentes** no menu lateral. Resultado esperado: a linha **Claude Code** mostra um destes estados: **Não instalado**, **Não conectado**, **Conectado**, **Desatualizado** ou **Não conferido**.
2. Clique em **Conectar**. Resultado esperado: o botão mostra **Conectando…**, o estado vira **Conectado** e o botão passa a ser **Desconectar**.
3. Abra uma conversa nova no Claude Code e peça "liste os projetos do Mobile Runner". Resultado esperado: o agente mostra os projetos cadastrados, com ambientes e plataformas.

### Acompanhar e manter a conexão

1. Com o agente trabalhando, olhe a página **Agentes**. Resultado esperado: aparece **Em uso**.
2. Se você mudar a pasta de dados, o estado vira **Desatualizado**. Clique em **Atualizar conexão**. Resultado esperado: o botão mostra **Atualizando…** e o estado volta a **Conectado**.
3. Para remover a ponte, clique em **Desconectar**. Resultado esperado: o estado passa a **Não conectado**, e as sessões já abertas continuam.

### Liberar o controle uma vez

1. Em **Neste Mac**, use o botão ou o link de cada item. Resultado esperado: o item some da lista ou mostra o passo que falta no sistema.
2. No grupo de cada Android, siga os passos de **Depuração USB**. Resultado esperado: cada Android conectado aparece com o nome dele; o aparelho mostra **✓ Pronto para o agente** quando autoriza este computador, ou diz o passo que falta (por exemplo, tocar em **Permitir** no aparelho).

<!--mac-->
No Mac, **Liberar** em **Ferramentas de desenvolvedor** abre a janela de senha do próprio macOS. Depois, o item some da lista e o Mac deixa de pedir sua senha cada vez que o agente abre o controle do iPhone ou do Simulador.
<!--/mac-->

### Exemplo real

Você abre **Agentes**, vê **Não conectado** e clica em **Conectar**. O estado vira **Conectado**. No Claude Code, você escreve: "roda a Loja no emulador e me mostra os erros de rede".

- O agente responde que escolheu o emulador `mobile-runner-34`, planejou sem pendências e iniciou a sessão.
- Em **Sessões**, a sessão aparece com o estado **Em execução**, e na página **Agentes** aparece **Em uso**.
- O agente lê as chamadas com status a partir de 400 e responde: "3 chamadas falharam: `POST /api/pedidos` com 500, duas vezes, e `GET /api/frete` com 404".

## Se der errado

### O estado ficou **Desatualizado**

Clique em **Atualizar conexão**.

### “Não foi possível conectar o Claude Code. Atualize-o e tente de novo.”

Atualize o Claude Code e clique em **Conectar** de novo.

### “O Claude Code não está instalado neste computador. Instale-o e abra esta página de novo.”

Use **Ver como instalar**, conclua a instalação e abra a página **Agentes** outra vez.

### “Não foi possível remover a conexão do Claude Code. Tente de novo.”

Clique em **Desconectar** de novo.

### O agente diz que não achou o Runner

- “O Mobile Runner não está instalado neste computador, então não foi possível abri-lo sozinho.” Instale o Runner com `scripts/install.sh` ([Instalar e atualizar](instalar-e-atualizar.md)) e peça de novo.
- “O Mobile Runner não abriu a tempo.” Abra o Mobile Runner à mão, espere a janela aparecer e peça de novo.
- “O Mobile Runner não respondeu.” Abra o Mobile Runner e peça de novo.

### O agente pede uma sessão que não existe mais

Peça a ele que liste as sessões de novo: ele precisa do identificador atual da sessão.

### O agente para e pede algo

É o comportamento certo: ele parou porque o passo é seu. Exemplos: preencher uma variável em **Projetos**, aprovar um diálogo do Runner, desbloquear o aparelho, conectar o cabo ou escolher entre dois aparelhos. Faça o que ele disse e peça "continua".

### O agente diz que o elemento não está mais na tela

A tela mudou entre a leitura e o toque. Peça "lê a tela de novo e tenta outra vez".

### O agente não consegue gravar nem capturar

A sessão precisa estar em execução, no navegador ou no Android. A gravação também pede 5 GB livres em disco: libere espaço em **Ajustes**, em **Liberar espaço** ([Ferramentas deste computador](pre-requisitos.md)).
<!--mac-->
No Mac, o Simulator do iPhone também grava e captura.
<!--/mac-->

### Relacionados

- [O que pedir ao Claude](claude-ferramentas.md) e [Receitas com o Claude](claude-receitas.md): os pedidos, com exemplos.
- [Executar no Android](android.md) e [Acompanhar o aparelho ao vivo](ver-aparelho-no-runner.md): o que o agente vê e controla.
- [Instalar o app no aparelho](instalar-no-aparelho.md): a instalação sem sessão que o agente também faz.
- [Gerenciar sessões](sessoes-e-aparelhos.md): os logs que o agente lê.
- [Exemplos de projetos](exemplos-de-projetos.md): os projetos que o agente pode rodar.
