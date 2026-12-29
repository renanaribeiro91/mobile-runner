# Executar no iPhone e simulador

## Para que serve

**O que é:** roda o projeto no simulador, um iPhone de mentira que funciona dentro do Mac, ou num iPhone de verdade. O app é instalado de verdade, então câmera, permissões e notificações funcionam como no aparelho.

**Quando usar:** quando o navegador e o Android não bastam, por exemplo para testar um app que depende de recursos do iOS. Este guia vale só para Mac.

O Runner prepara o código, instala as bibliotecas nativas com o CocoaPods, compila com o Xcode, instala e abre. Você não digita esses comandos. O que o Runner assume nesse caminho está em [O que o Runner faz](../projetos/o-que-o-runner-faz.md).

Num iPhone de verdade, a Apple só abre o app assinado por uma equipe de desenvolvimento. O Runner resolve isso sozinho com a equipe, o certificado e os perfis que já estão no Xcode deste Mac (a equipe do projeto, o perfil que cobre o app ou o certificado de desenvolvimento do Mac) e deixa o Xcode registrar o aparelho. Só pede conta se o Mac não tiver nenhuma equipe. No Simulador, no Android e no navegador não há assinatura a resolver.

Se o seu Xcode é o 27 ou mais novo, ele tem duas exigências que muitos projetos ainda não cumprem: o iOS 27 só abre apps que adotam **cenas** (UIScene), e o Xcode só compila para iOS 15 ou mais novo. O Runner ajusta isso sozinho, só na cópia da sessão; o seu projeto não muda. Ele avisa antes de você iniciar, em **Nova sessão** e na página do projeto, e registra nos logs o que fez. Em **Ajustes**, a linha do Xcode diz quantos projetos ainda não estão prontos. O app que já tem cenas, ou que cria a própria janela, fica como está. Para a loja, o projeto precisa da mudança dele: no Capacitor, o caminho é o [guia oficial de atualização para o 8.5](https://capacitorjs.com/docs/updating/8-5).

### Simulador ou iPhone de verdade

| | Simulador | iPhone de verdade |
| --- | --- | --- |
| O que é | iPhone virtual dentro do Mac | Seu iPhone, ligado por cabo |
| Aparece em **Aparelho** como | O nome com a versão, como "(iOS 17.5)" | O nome do aparelho, com "(USB)" ou "(Wi-Fi)" |
| Escolhido sozinho em **Automático** | Sim | Nunca |
| Assinatura do app | Não precisa | Precisa do perfil de desenvolvimento do seu Xcode |
| Caminho até o Mac (Live Reload) | O próprio Mac, sem rede | A rede local, com ou sem VPN; se ela não chega ao Mac, o túnel do automatizador, pelo cabo ou pelo Wi-Fi |

Um **scheme** é o nome do alvo que o Xcode compila. O projeto declara qual usar no arquivo `.mobile-runner.json`.

## Antes de começar

- Um Mac com o Xcode instalado e com os termos aceitos, o que você faz em **Ajustes**. O Xcode em si vem da App Store.
- Projeto cadastrado com **iPhone** configurado para o ambiente ([Configurar o projeto](../projetos/arquivo-do-projeto.md)).
- Em **Ajustes**, o grupo **Para rodar no iPhone** em ordem. O Runner instala o simulador com **Instalar simulador do iPhone** e o CocoaPods com **Instalar CocoaPods** ([Ferramentas deste computador](../comecar/pre-requisitos.md)).
- Os valores das variáveis do ambiente ([Escolher ambiente](../projetos/ambientes.md)).
- Para um iPhone de verdade: o aparelho conectado por cabo, desbloqueado, com a confiança neste computador aceita e o Modo Desenvolvedor ligado.

## Passos

1. Em **Nova sessão**, escolha o **Projeto**, em **Plataforma** **iPhone**, o que você quer fazer e, em **Detalhes**, o **Ambiente**. Resultado esperado: o campo **Aparelho** aparece.
2. Abra **Aparelho**. Resultado esperado: a lista traz os simuladores com a versão do iOS, como "(iOS 17.5)", e os iPhones conectados, com "(USB)" ou "(Wi-Fi)". O simulador termina em "(ligado)" ou em "(liga sozinho)", quando está desligado.
3. Escolha um item (os iPhones de verdade vêm separados dos simuladores) ou deixe **Automático**; a opção diz qual vai usar, e o Runner lembra a sua escolha na próxima sessão do projeto. Resultado esperado: o Runner usa o primeiro simulador ligado ou liga o primeiro disponível. Ele nunca escolhe um iPhone de verdade sozinho.
   Para outro modelo, clique em **Criar aparelho**, escolha o **Modelo**, que mostra o tamanho da tela em pontos, como iPhone 17 Pro (402 × 874), e o **Sistema** que ele roda, e clique em **Criar aparelho**. Resultado esperado: o Simulador aparece na lista, já escolhido, com o nome “Mobile Runner - ” e o modelo. **Apagar aparelho** remove só os que o Runner criou, desligados. Sem nenhum iOS instalado, a janela oferece **Instalar simulador do iPhone**.
4. Clique em **Iniciar sessão** e resolva as pendências em **Verificações**, se houver. Resultado esperado: a sessão aparece em **Sessões**.
5. Em **Sessões**, acompanhe **Build**. Resultado esperado: o Runner prepara o CocoaPods, compila, liga o simulador se preciso e abre o app. A primeira compilação é a mais demorada; na seguinte, o log diz "App nativo igual ao da sessão anterior: reaproveitado", a menos que o código nativo tenha mudado.
6. Para um iPhone de verdade, conecte o aparelho por cabo, desbloqueie-o e toque em **Confiar** se ele perguntar. Resultado esperado: o aparelho aparece em **Aparelho** e, ao iniciar, o Runner compila, instala e abre o app.

Para ver o Simulador numa janela própria, abra a sessão e clique em **Abrir fora do Runner**, entre as teclas do aparelho. Resultado esperado: o app Simulator abre nesse aparelho, sem reiniciar nada, e a imagem continua no Runner.

### Exemplo real

Projeto `loja-app`, ambiente `homologacao`, plataforma **iPhone**, simulador:

- Escolha **Desenvolver** e deixe **Aparelho** em **Automático**. Resultado esperado: o Runner liga o primeiro simulador da lista.
- Inicie `loja-app`. Resultado esperado: em **Sessões**, o estado chega a **Em execução** e o painel mostra o simulador **Ao vivo**.
- Salve um arquivo de tela na pasta. Resultado esperado: a mudança aparece no simulador sem reinstalar.
- Para repetir no seu iPhone, conecte o cabo, desbloqueie, toque em **Confiar** e escolha o iPhone pelo nome em **Aparelho**. Resultado esperado: o selo passa de **Live Reload · aguardando** a **Live Reload · conectado** quando o app faz o primeiro pedido ao Mac.

### O que você vê

- No simulador e no iPhone, a tela aparece sozinha no painel da sessão, e você clica e digita por ela. Com iOS 27 ou mais novo isso vale com cabo ou sem. Num iPhone mais antigo sem cabo, o painel espera você escolher **Mobile Runner** em **Espelhar Tela**, no próprio iPhone, e a tela entra ao vivo ([passos](../acompanhar/espelhamento.md#ver-um-iphone-sem-cabo)). O toque leva alguns minutos para ficar pronto só na primeira vez neste Mac.
- Num iPhone de verdade com **Desenvolver**, o selo começa em **Live Reload · aguardando** e passa a **Live Reload · conectado** quando o app faz a primeira requisição ao Mac. Com **Testar uma branch** é igual, com o selo **Branch no Runner**: o app carrega as telas pelo Mac e o Runner precisa estar aberto.
- Num iPhone de verdade, **Desenvolver** e **Testar uma branch** usam a rede local até o Mac, e o iPhone pode pedir para permitir a rede local: aceite. Se ela não chega ao Mac, o automatizador leva os pedidos do app, se **Agente pode tocar e digitar** estiver ligado. **Instalar o app** não usa nenhum dos dois.
- O simulador roda dentro do Mac e usa a mesma rede; não precisa de caminho especial para o servidor.

## Se der errado

| O que aparece | Causa | O que fazer |
| --- | --- | --- |
| "O Xcode ainda não terminou a primeira preparação neste Mac." | Faltam os termos ou a primeira preparação do Xcode. | Em **Ajustes**, use **Aceitar os termos do Xcode**. |
| "Não foi possível preparar as dependências do iOS; confira os logs da sessão." | O CocoaPods não instalou as dependências. | Selecione a sessão e procure a falha na etapa **Build**. Confira a VPN. |
| "Não foi possível gerar o app para iOS; confira os logs da sessão." | O Xcode não compilou o projeto. | Leia a primeira falha nos logs de **Build**; a causa que o Xcode deu vem junto da mensagem. |
| "O iPhone só aceita apps assinados por uma equipe de desenvolvimento Apple, e este Mac não tem nenhuma." | Nenhuma equipe nem certificado de desenvolvimento neste Mac. | Abra o Xcode, entre com o Apple ID em **Ajustes > Contas** e crie o certificado em **Gerenciar Certificados**. |
| "Escolha o scheme deste ambiente no arquivo do projeto (.mobile-runner.json)" | O projeto não diz qual scheme compilar. | Declare `scheme` no ambiente ([Configurar o projeto](../projetos/arquivo-do-projeto.md)). |
| "Não há perfil de desenvolvimento do Xcode para este app." | Falta o perfil de assinatura. | Abra o projeto no Xcode uma vez, com a sua conta Apple, para criar o perfil. |
| "O Modo Desenvolvedor está desligado no iPhone." | A opção está desligada no aparelho. | Ative em Ajustes, Privacidade e Segurança, Modo Desenvolvedor, reinicie o aparelho. Se a opção não aparece, a TI pode ter bloqueado. |
| "O iPhone não confia no desenvolvedor do app." | O aparelho ainda não confiou no perfil. | Em Ajustes, Geral, VPN e Gerenciamento de Dispositivo, escolha **Confiar**. |
| "O iPhone não confia neste computador." | A conexão não foi autorizada. | Desbloqueie o aparelho, toque em **Confiar** e tente de novo. |
| "O iPhone está bloqueado. Desbloqueie a tela: o Runner continua sozinho." | A tela está bloqueada. | Desbloqueie. O Runner instala e abre o app sem precisar iniciar de novo. |

Para outros erros, veja [Resolver problemas](../problemas/problemas.md). Para o Claude controlar o iPhone de verdade, veja [Usar com o Claude](../claude/claude.md).

### Relacionados

- [Executar no Android](android.md), o caminho equivalente para celular Android.
- [Live Reload e Branch](live-reload.md), o que fica no aparelho em cada modo.
- [Acompanhar o aparelho ao vivo](../acompanhar/ver-aparelho-no-runner.md), a imagem e os controles no painel.
- [Rede e VPN](rede-e-vpn.md), como o Runner escolhe o endereço para o aparelho.
