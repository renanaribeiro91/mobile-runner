# O que o Runner faz

## Para que serve

**O que é:** o mapa de quem faz o quê entre você e o Runner.

**Quando usar:** quando você não sabe se algo é com você (escrever no arquivo, preencher um valor) ou com o Runner (instalar, compilar, abrir o app).

Mostra onde termina o seu trabalho e onde começa o do Runner.

- Você escreve no `.mobile-runner.json` o que rodar, por ambiente, variante (uma versão do mesmo app com outra marca) e plataforma, e preenche os valores das variáveis.
- O Runner cuida do como e do onde, da cópia do código ao app aberto no aparelho.

Os trabalhos nativos são os que compilam e instalam o app no celular. O Gradle compila apps Android. O `adb` conversa com o aparelho Android.
<!--mac-->
O Xcode compila apps de iPhone. O CocoaPods baixa as bibliotecas nativas do iPhone.
<!--/mac-->
O Runner usa essas ferramentas sozinho, e você não digita nenhuma.

Três palavras aparecem neste guia:

- **Build** é gerar o app a partir do código-fonte.
- **Plataforma nativa** é o Android: o app é instalado no aparelho, em vez de abrir numa página web.
<!--mac-->
- No Mac, o iPhone também é plataforma nativa.
<!--/mac-->
- **Capacitor** é a ferramenta que empacota o app web dentro do app nativo. O comando `cap copy` copia o build web para o projeto nativo.

Este guia é o mapa: quem faz o quê, o que acontece ao clicar em **Iniciar sessão** e o que o Runner resolve sozinho. Os passos de cada plataforma estão nos guias de execução.

As partes do Runner, o caminho de uma sessão e a tela da sessão estão em [Como o Runner funciona](como-o-runner-funciona.md).

## Antes de começar

Tenha um projeto cadastrado ([Cadastrar projeto](cadastrar-projeto.md)).

## Passos

### 1. Entender o que é de quem

1. Compare as duas colunas. Resultado esperado: você sabe o que escrever no arquivo e o que deixar com o Runner.

| Você configura | O Runner assume |
| --- | --- |
| Os ambientes, por exemplo `dsv`, `hml` e `prd`, e as variantes, se houver | A cópia de trabalho da sessão, isolada da sua pasta |
| As plataformas de cada ambiente | A versão do Node que o projeto pede |
| Os scripts de cada combinação | A instalação das dependências, pelo lockfile, o arquivo que fixa a versão exata de cada pacote |
| Os nomes das variáveis no arquivo e os valores na aba **Variáveis** | A ordem dos scripts e a parada no primeiro erro |
| `port`, `args`, `flavor` e `scheme`, quando o projeto precisa | A entrega das variáveis, a porta, o aparelho ou emulador, a instalação do app, os logs e as evidências |

Você não escreve comandos de build nativo nem instala o app: isso é do Runner. As propriedades do arquivo e o que pode ir nos scripts de cada plataforma estão em [Configurar o projeto](arquivo-do-projeto.md).

### 2. Acompanhar o que acontece ao clicar em Iniciar

1. Clique em **Iniciar sessão** em **Nova sessão**. Resultado esperado: o Runner confere a seleção com o arquivo do projeto e mostra os avisos. Se algo impede a sessão, diz o quê e como resolver.
2. Observe as etapas em **Sessões**. Resultado esperado: cada etapa corresponde a um trabalho do Runner, descrito na tabela.

| Etapa | O que o Runner faz |
| --- | --- |
| **Copiar código** | Prepara a cópia de trabalho. Com **Testar uma branch**, é o último commit da branch ou tag. Com **Desenvolver**, é o commit mais as alterações da sua pasta e, depois, cada arquivo salvo. |
| **Dependências** | Usa o Node que o projeto pede, instalando-o se faltar, e instala as dependências na cópia, pelo lockfile. Reaproveita o que já baixou antes para o mesmo lockfile. |
| **Preparar** | Entrega as variáveis e roda os scripts um a um, na ordem escrita, parando no primeiro que falhar. Nas plataformas nativas, depois do último script, compila o app. |
| **Iniciar** | No navegador, deixa o servidor no ar e abre a tela. Nas plataformas nativas, liga o emulador se preciso, instala o app e o abre. |

3. Acompanhe os logs e as evidências em **Sessões**. Resultado esperado: logs, capturas e vídeos ficam guardados com a sessão ([Gerenciar sessões](../acompanhar/sessoes-e-aparelhos.md)).

### 3. Saber o que roda em cada plataforma

1. Confira a natureza dos scripts de cada plataforma. Resultado esperado: você coloca cada script no lugar certo.
   - Navegador. Os scripts rodam em ordem, e o último é o servidor. Ele fica no ar e é o que o Runner abre.
   - Android. Os scripts são passos que terminam, como o build web e a cópia para o Capacitor, a ferramenta que empacota o app web dentro do app nativo. Depois do último, o Runner compila com o Gradle, instala e abre.
<!--mac-->
   - iPhone e simulador. Igual ao Android, com o Xcode no lugar do Gradle. O Runner também prepara o CocoaPods antes de compilar.
<!--/mac-->

Um comando que fica servindo, como `start`, pertence ao Navegador. Numa plataforma nativa ele seria tratado como passo, e o Runner esperaria para sempre que ele terminasse.

### 4. Conhecer os trabalhos nativos que o Runner assume

Estes são os trabalhos que você não precisa fazer nem escrever. Cada um aparece nos logs da sessão.

| Trabalho | O que o Runner faz |
| --- | --- |
| Node | Baixa a versão que o projeto pede, confere o checksum e a guarda na pasta de dados do Runner, sem trocar o Node do computador. |
| Dependências | Instala com npm, yarn ou pnpm pelo lockfile, sem rodar os scripts de ciclo de vida dos pacotes. Guarda o resultado e o reaproveita na próxima sessão com o mesmo lockfile. |
| Java | Usa o Java que o projeto Android pede. Se ele não está instalado, usa o 21, o 17 ou o 11, nessa ordem, e avisa no log. Se o `JAVA_HOME` já aponta para outra versão, o Runner o respeita e avisa no log. |
| Gradle | Compila o app Android em depuração com o `gradlew` do próprio projeto. Usa o flavor do ambiente: o declarado no arquivo ou o de mesmo nome do ambiente. Sem flavors, compila o build de depuração padrão. |
| Licenças e pacotes do Android SDK | Se o Gradle pedir uma licença ou um pacote que falta, o Runner aceita ou instala com o `sdkmanager` e repete o passo. |
| Reparos automáticos | Para cada causa conhecida, o Runner tenta uma correção por compilação e repete o passo: cache do Gradle corrompido, JDK incompatível e arquivos web desatualizados (`cap copy`). Se não resolver, a sessão falha dizendo a causa. |
<!--mac-->
| Reparos no iPhone | Pods fora de sincronia, incompletos ou que não baixaram, e DerivedData antigo, com uma tentativa por compilação. A primeira abertura do Xcode não é reparada: o Runner mostra a ação exata. |
<!--/mac-->
<!--mac-->
| Xcode | Compila o app do iPhone em depuração com o scheme do ambiente. No simulador, assina o app só neste Mac (assinatura local, sem time nem perfil), para ele manter as entitlements do projeto, como o Xcode faz; no iPhone físico, usa o perfil de desenvolvimento que o seu Xcode já tem. |
| CocoaPods | Se o projeto tem `Podfile` e os Pods ainda não estão instalados, instala. |
<!--/mac-->
| Aparelho ou emulador | Escolhe o aparelho que você indicou ou o primeiro conectado. Um emulador Android desligado é ligado com o `emulator` e o Runner espera terminar de iniciar; ele não abre janela própria. |
<!--mac-->
| Simulador do iPhone | Se estiver desligado, o Runner o liga e espera terminar de iniciar. Num iPhone bloqueado, avisa e continua assim que você desbloquear. |
<!--/mac-->
| Instalar e abrir o app | Instala o app compilado no aparelho e o abre. No Android, instala no perfil pessoal, como o Android Studio; com perfil de trabalho, só instala nele se você escolher. |
| Cabo USB | Num Android físico ligado por cabo, o Runner liga o aparelho ao servidor do computador pelo cabo (`adb reverse`). A rede não entra no caminho. |
| Tela bloqueada | Num Android sem PIN, o Runner destrava a tela. Com PIN, avisa na sessão e continua assim que você desbloquear. A espera não vira erro. |
| Portas | Reserva uma porta livre para o servidor da sessão, ou usa a fixa do arquivo (`port`); se ela está ocupada, a verificação avisa. No Live Reload nativo, o Runner abre rotas próprias até o servidor e até cada projeto ligado, e as fecha ao parar a sessão. |
| App já compilado | No Live Reload, o app é só a casca nativa: se a pasta nativa (`ios/` ou `android/`), o lockfile, a configuração do Capacitor, os passos, as variáveis do build e a versão da ferramenta de compilação são os mesmos da última compilação, reaproveita o app gerado, confere o SHA-256 e diz no log "App nativo igual ao da sessão anterior: reaproveitado". Se algo nativo mudou, o log diz "Código nativo mudou: compilando". Em Branch o app carrega a web, então vale a mesma versão do código. Duas sessões que querem o mesmo app compilam uma vez. |

Com o projeto ficam os scripts do arquivo: o build do app web e a preparação do projeto nativo, como `cap copy`. Sem scripts declarados, o Runner usa o padrão do Capacitor, que é o build web e `cap copy`, e nunca roda `cap sync`. Compilar, instalar e abrir o app é sempre do Runner.

O que fica com você: escrever o arquivo do projeto, cuidar do código e das credenciais, ligar a VPN e aceitar as políticas do aparelho, como a depuração USB.
<!--mac-->
No iPhone, instalar o Xcode também é com você.
<!--/mac-->

### 5. Saber qual código vai para o app

1. Escolha **O que você quer fazer** em **Nova sessão**. Resultado esperado: você sabe o que será executado.

| Opção | O que entra |
| --- | --- |
| **Testar uma branch** | O commit da branch ou tag escolhida. O Runner busca a versão mais nova no servidor Git, sem mexer na sua pasta; no celular, o app carrega as telas pelo Runner, sem recarga. Alterações sem commit na pasta não entram. |
| **Desenvolver** | O commit da branch em que a pasta está, mais as alterações que a pasta já tem, antes de os scripts do projeto rodarem, e cada arquivo salvo depois. |

Arquivos de segredo nunca são copiados para a sessão: `.env` e `.env.*`, `secrets.*`, `.npmrc` e arquivos `.pem`, `.p12`, `.keystore` e `.jks`.

No Live Reload nativo, o app instalado carrega o servidor do Navegador do mesmo ambiente, e a atualização chega sem reinstalar. Se o ambiente não tiver servidor no Navegador, a verificação avisa. Mais em [Live Reload](../rodar/live-reload.md).

### 6. Saber de onde vêm as variáveis

1. Preencha os valores na aba **Variáveis**. Resultado esperado: a sessão recebe as variáveis que o arquivo declara em `variables`, com os valores guardados no Runner. O `.env` da pasta não é lido. Regras e importação em [Escolher ambiente](ambientes.md).

### Exemplo: um clique em Iniciar sessão, no Android

A Loja é um app Ionic. Você escolhe **Desenvolver**, a plataforma **Android** e o ambiente `dsv`, e clica em **Iniciar sessão**. O que cada parte faz:

| Quem | O que faz |
| --- | --- |
| Você, antes | Escreveu no `.mobile-runner.json` `"android": { "scripts": ["build", "cap:android"] }` e preencheu `API_URL` na aba **Variáveis**. |
| Runner, **Copiar código** | Copia o commit e as suas alterações para a pasta de trabalho da sessão. |
| Runner, **Dependências** | Usa o Node 22 e instala as dependências pelo lockfile. |
| Runner, **Preparar** | Entrega `API_URL`, roda `build`, depois `cap:android`, e compila o app com o Gradle. |
| Runner, **Iniciar** | Liga o emulador, instala o app e o abre. |
| Você, depois | Abre **Sessões**, vê o app e edita o código: cada arquivo salvo chega ao app. |

### O que o Runner resolve sozinho

| Situação | O que o Runner faz |
| --- | --- |
| Falta o Node da versão pedida | Instala o Node para uso próprio. Para Java, Android SDK e emulador, oferece instalar em **Ajustes**. |
| O download do Node é cortado pela rede da empresa | Retoma o download e aceita um espelho da empresa ([Ferramentas deste computador](../comecar/pre-requisitos.md)). |
| Cache de dependências corrompido | Apaga o cache e repete a instalação uma vez. |
| Sem acesso ao Git remoto, em **Testar uma branch** | Se a branch já foi baixada, avisa a causa e qual versão vai rodar (commit, data e hora) e roda essa, em vez de bloquear. Se nunca foi baixada, bloqueia com a causa e a ação (VPN ou login). |
| Pendência de rede: registro npm, proxy ou certificado | Confere de novo quando a janela volta ou a rede volta e, com a janela à vista, a cada 20 segundos, com intervalos cada vez maiores (até 2 minutos) se nada mudar. A pendência some quando você liga a VPN ou informa o certificado em **Ajustes**. |
| Porta fixa do servidor ocupada | Mostra quem a usa e oferece **Parar sessão** ou **Encerrar processo**. |
| VPN ligada | Mantém o caminho do aparelho: `adb reverse` no Android, IPv4 da rede local ou, sem IPv4, o IPv6 ([Rede e VPN](../rodar/rede-e-vpn.md)). |
| Mudou de branch na pasta durante o Live Reload | Mantém o app na branch em que a sessão começou e avisa no log. |

Falhas conhecidas da compilação nativa são reconhecidas pela saída da ferramenta. O Runner corrige e repete o passo uma vez; o log registra o que foi feito.

| Falha | Correção automática |
| --- | --- |
| Licença ou pacote do Android SDK faltando | Aceita as licenças ou instala o pacote que o Gradle pediu. |
| Java incompatível com o projeto Android | Usa o Java da versão pedida, se estiver instalado. |
| Cache do Gradle corrompido | Para o Gradle e compila de novo com limpeza. |
| Arquivos web desatualizados no projeto nativo | Copia o build web de novo para o projeto nativo. |
<!--mac-->
| Pods fora de sincronia, incompletos ou desatualizados | Roda a instalação dos Pods de novo, refazendo o Pod que falta. |
| Download de um Pod interrompido | Retoma o download até completar e o guarda no cache do CocoaPods. |
| Cache de compilação do Xcode inconsistente | Apaga o cache da sessão e compila de novo. |
<!--/mac-->

O Runner não resolve erro de código do seu projeto, script que não existe, credencial inválida nem política da empresa que bloqueia a instalação do app. Nesses casos a mensagem aponta o caso e o que fazer.

### Onde ficam as coisas

Tudo o que o Runner produz fica na pasta de dados dele, `~/.mobile-runner`, separada do seu projeto:

- cópias de trabalho, estado das sessões, logs, evidências, apps gerados e ferramentas instaladas;
- excluir uma sessão remove os arquivos dela;
- **Liberar espaço**, em **Ajustes**, limpa o que dá para refazer ([Ferramentas deste computador](../comecar/pre-requisitos.md)).

O Runner só lê a sua pasta de projeto. A exceção é o que você pede: **Salvar no projeto**, na aba **Configuração**, grava o `.mobile-runner.json`.

## Se der errado

### A sessão fica esperando num passo de plataforma nativa

Algum script é um servidor, como `start`. Mova-o para o Navegador e deixe só scripts que terminam.

### Aviso de variável faltando

Preencha o valor na aba **Variáveis** e inicie de novo. Variável obrigatória sem valor gera aviso, e a sessão roda mesmo assim.

### “O projeto mudou depois da verificação”

Clique em **Iniciar sessão** de novo.

### “A porta do servidor está ocupada. Encerre o programa que a usa e tente de novo.”

Outro programa usa a porta. Na verificação, use **Parar sessão** ou **Encerrar processo**, ou deixe o Runner escolher a porta com `${PORT}` em `args` ([Configurar o projeto](arquivo-do-projeto.md)).

### O app aparece no aparelho mas não atualiza ao salvar um arquivo

A sessão não foi iniciada com **Desenvolver**, ou o ambiente não tem servidor configurado no Navegador. Configure o Navegador do ambiente ([Configurar o projeto](arquivo-do-projeto.md)) e inicie uma nova sessão.
