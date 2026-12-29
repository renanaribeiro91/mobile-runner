# Acompanhar o aparelho ao vivo

## Para que serve

Mostra, dentro do Runner e ao lado dos logs, a tela do aparelho de uma sessão em execução. Isso existe para você ver o app, e ler o que ele registra, sem olhar para dois lugares. No Android você toca e digita na própria imagem.

Também dá para capturar imagens e gravar a tela em vídeo, com um arquivo que conta o passo a passo do que aconteceu, para anexar a um ticket ou a um relato de bug.

**Quando usar:** para reproduzir um bug com a tela e os logs lado a lado, ou para gravar o que aconteceu e anexar ao ticket.

| Botão | O que faz |
| --- | --- |
| Ícone **Capturar a tela** | Salva uma imagem PNG da tela agora. |
| Ícone **Gravar a tela** | Começa um vídeo da tela. O mesmo ícone vira **Parar gravação**, com um ponto vermelho e o tempo. |
| Ícone **Salvar passo a passo com o vídeo** | Ligado, salva junto do vídeo um arquivo com cada toque, o minuto, as chamadas e os erros. Vem ligado, e o Runner lembra a sua escolha. |
| **Reconectar** | Pede a imagem de novo quando a transmissão cai. |
| Seta de **Elementos** (aba **Inspetor**) | Como no Chrome: passe o mouse na imagem para ver o contorno do elemento e clique para achá-lo em **Elementos**. |

Para mostrar um celular sem projeto nem sessão, ou dois lado a lado, use **Espelhamento** ([Espelhar celulares](espelhamento.md)).

## Antes de começar

- Uma sessão em execução num aparelho, com o app já aberto ([Executar no Android](../rodar/android.md)). Sessões do navegador não têm painel de aparelho.
<!--mac-->
- Para iPhone e simulador, [Executar no iPhone e simulador](../rodar/iphone-e-simulator.md).
<!--/mac-->
- Para gravar vídeo, o disco precisa ter pelo menos 5 GB livres. O Runner confere quando você clica em **Gravar**, antes de começar. **Capturar** (imagem) e **Salvar logs** só precisam de espaço para o próprio arquivo.

## Passos

### Ver a tela

1. Abra **Sessões** e selecione a sessão. Resultado esperado: o painel do aparelho aparece ao lado dos logs assim que o aparelho está pronto, com o app ainda sendo gerado. Clique e arraste já valem desde a primeira imagem, sem esperar o app abrir. A barra abaixo da tela tem as teclas do aparelho e, depois de um traço, os ícones **Capturar a tela** e **Gravar a tela**; passe o mouse para ler a dica. Enquanto o app é gerado, a barra traz só as teclas; captura e gravação chegam quando o app abre.
2. Leia o cabeçalho do painel. Resultado esperado: ele traz o nome do aparelho e, ao lado, o tipo (**Emulador** ou **Aparelho físico**) e, quando o Runner consegue ler, a versão do sistema, como `Emulador · Android 14`.
3. No Android, espere a imagem. Resultado esperado: o selo do painel passa de **Conectando…** para **Ao vivo**. O Runner só envia a imagem enquanto o painel está visível na janela, para poupar o computador.
<!--mac-->
4. No simulador ou num iPhone de verdade, abra a sessão. Resultado esperado: a tela aparece e você já clica por ela, sem nada a preparar. Com iOS 27 ou mais novo, ou no cabo, ela entra sozinha. Num iPhone mais antigo sem cabo, o painel mostra **Esperando o iPhone** e os passos: no iPhone, **Central de Controle**, **Espelhar Tela**, **Mobile Runner** ([passos](espelhamento.md#ver-um-iphone-sem-cabo)). É o mesmo vídeo do **Espelhamento**: se o iPhone já está nele, a sessão o mostra na hora. Se o cabo soltar ou a rede cair, o painel diz **Reconectando** e a imagem volta sozinha. No iPhone, o teclado funciona quando o app abre; no iOS 26 ou mais antigo, o clique também, e só dentro do app: aviso do sistema e outros apps, toque no próprio iPhone.
<!--/mac-->

### Usar o aparelho pela imagem

Clique na imagem antes de digitar, para o teclado do computador falar com ela.

- Um clique é um toque. Arrastar desliza. A roda do mouse também desliza a tela.
- No teclado, letras, números e símbolos sem acento vão para o aparelho. **Enter** confirma, **Backspace** apaga e **Esc** volta.
- Abaixo da imagem ficam os botões **Voltar**, **Início** e **Apps recentes**, que fazem o papel dos botões do aparelho.
<!--mac-->
- No iPhone e no simulador fica só **Início**, e **Esc** não tem efeito.
- Num iPhone de verdade, o seu clique vai para a página do app. O que é do iPhone, como um aviso de permissão, a câmera, a lista de um campo de seleção e o botão **Início**, você toca no próprio aparelho, e a imagem acompanha.
<!--/mac-->

Letras com acento, como `ç` e `ã`, não são enviadas pelo teclado do computador. Para escrevê-las, use o teclado do próprio aparelho.

### Capturar a tela

1. Clique em **Capturar a tela**. Resultado esperado: aparece **Salvo em** com a pasta `recordings` e o botão **Mostrar na pasta**. A imagem é um PNG chamado projeto, branch, `captura` e a data e hora. Ela também entra na pasta de evidências da sessão, assim como os vídeos.

### Gravar a tela

1. Clique em **Gravar a tela**. Resultado esperado: o ícone passa a mostrar um ponto vermelho com o tempo decorrido (dica **Parar gravação**), e o painel mostra "Gravando" com o tempo.
2. Reproduza o cenário no aparelho e clique em **Parar gravação** (o mesmo ícone). Resultado esperado: aparece **Salvando gravação…** e, depois, **Vídeo e passo a passo salvos em** (ou só **Salvo em**, com o passo a passo desligado), com a pasta e o botão **Mostrar na pasta**; o aviso some depois de alguns segundos. O vídeo não tem som e vem em MP4 ou WebM, conforme o computador.

O arquivo fica na pasta `recordings`, dentro da pasta de dados do Runner, e se chama projeto, branch, `gravacao` e a data e hora. No navegador, fica na pasta `videos` da própria sessão.

### Salvar o passo a passo do vídeo

O passo a passo é um arquivo `.md` com o mesmo nome do vídeo, na mesma pasta. Ele responde "o que foi feito e o que deu errado" sem ninguém precisar assistir ao vídeo inteiro: cole o texto no ticket e anexe o vídeo.

1. Antes de gravar, confira o ícone **Salvar passo a passo com o vídeo**, ao lado de **Gravar a tela**. Resultado esperado: ele aparece aceso quando está ligado. Clique para ligar ou desligar.
2. Grave, use o app e clique em **Parar gravação**. Vale o toque dado no celular, o clique na imagem do Runner e o que o agente fizer. Resultado esperado: os dois arquivos aparecem na mesma pasta.

Exemplo do arquivo, num app de loja:

> **Passo a passo do vídeo**
>
> - Projeto: Loja
> - Ambiente: Homologação
> - Vídeo: loja-ajuste-pedidos-gravacao.mp4 (00:52)
> - Resultado: 3 passos, 1 falha (passo 3)
>
> **00:04 · 1. Tocou em “Entrar”**
>
> - POST /login 200, 340 ms
> - Resposta:
>
>   ```json
>   {
>     "perfil": "cliente",
>     "token": "•••"
>   }
>   ```
>
> - Analytics: login_sucesso
>
>   ```json
>   {
>     "origem": "tela de entrada"
>   }
>   ```
>
> - Abriu a tela “Início”
>
> **00:12 · 2. Abriu a câmera**
>
> - Voltou ao app em 00:20
>
> **00:23 · 3. Tocou em “Pedidos”** · falhou
>
> - GET /pedidos 500, 1,2 s (3 vezes)
> - Resposta:
>
>   ```json
>   {
>     "erro": "Serviço indisponível"
>   }
>   ```
>
> - Na tela: “Algo falhou”

| O que entra | O que fica de fora |
| --- | --- |
| Toque, com o nome do botão | Rolagem da tela |
| Campo preenchido, só o nome do campo | O texto digitado |
| Teclado de senha mostrado pelo app, como um passo só | Quais teclas foram tocadas |
| Chamada que o passo causou; a repetida aparece uma vez, com o total | Imagens, fontes e arquivos do próprio app |
| Resposta da chamada, como objeto, com senha, token, nome, CPF, telefone e e-mail cobertos; a repetida mostra a primeira | Cabeçalhos e tokens |
| Tela que abriu, aviso que apareceu, erro do app, app que fechou | Bateria, sinal e outras mensagens do aparelho |
| Câmera, galeria, navegador e ajustes; permissão pedida e a resposta | Notificações dos seus outros apps |
| Evento de analytics, com o objeto que o app mandou dentro dele | O que passa de 4.000 letras numa resposta: ela é cortada, e a inteira fica nos **Logs** |

Confira o arquivo antes de anexar: o Runner cobre o que reconhece pelo nome do campo ou pelo formato, e um dado pessoal num campo com outro nome pode aparecer.

O fim do arquivo diz quantas linhas de log ficaram de fora. O log completo continua em **Salvar logs**.

O que o app abre fora da página (câmera, permissão, notificação) é lido quando ele usa os recursos nativos do Capacitor. No Android, o Runner também lê do próprio aparelho para onde a pessoa foi e a resposta à permissão.


Só uma gravação por vez roda em cada sessão. Para reunir o resumo, os logs e as requisições da sessão numa pasta pronta para o ticket, peça ao Claude ([Usar com o Claude](../claude/claude.md)).

Na barra acima da tela, **Voltar**, **Avançar**, **Recarregar** e **Endereço do app** mexem na página do app, como num navegador ([Executar no navegador](../rodar/navegador.md)).

### Exemplo real

Você testa a tela de pagamento de `loja-web` no emulador e precisa do vídeo para o ticket:

- Com a sessão em execução, espere o selo **Ao vivo** no painel do aparelho. Resultado esperado: a tela do emulador aparece ao lado dos logs.
- Toque no botão de pagamento e clique em **Gravar a tela**. Resultado esperado: o ícone passa a mostrar o ponto vermelho com o tempo decorrido.
- Clique no mesmo ícone (**Parar gravação**). Resultado esperado: aparece **Vídeo e passo a passo salvos em** com a pasta `recordings` e o botão **Mostrar na pasta**. Os dois arquivos têm o mesmo nome.

## Se der errado

### A imagem não aparece

Confira se o aparelho continua ligado e conectado. A mensagem “A transmissão da tela terminou” e o selo **Sem imagem** pedem o mesmo: clique em **Reconectar** no painel.

### O painel mostra Sem vídeo

Aparece “Não foi possível mostrar a tela aqui. O app continua rodando no aparelho.” O computador não decodificou o vídeo do aparelho. Use o aparelho diretamente e leia os logs na própria sessão.

### Os ícones de capturar e gravar estão desabilitados

Eles dependem da imagem ao vivo. Espere o selo **Ao vivo**.

### “O espaço em disco está abaixo de 5 GB.”

A gravação não começa. Libere espaço em **Ajustes**, em **Liberar espaço**, e clique em **Gravar a tela** de novo.

### “Já existe uma gravação em andamento nesta sessão.”

Clique em **Parar gravação** antes de começar outra.

### O passo a passo saiu sem passos

O arquivo diz “Nenhum toque foi registrado enquanto o vídeo gravava.” Os toques são lidos na página do app: um app sem página (todo nativo) ou uma sessão sem console e rede nos **Logs** não os informa. O vídeo está completo do mesmo jeito.

### “A gravação não gerou vídeo.”

Confira se o aparelho continua conectado e grave de novo.

### O aparelho está bloqueado

Desbloqueie a tela: a sessão espera e abre o app sozinha ([O que o Runner faz](../projetos/o-que-o-runner-faz.md)).
<!--mac-->

### O painel do iPhone mostra um erro em vez da imagem

Leia o motivo no painel e clique em **Reconectar** depois de resolver. Se o iPhone só está bloqueado, o painel pede para desbloquear e continua sozinho. Se ele pede o código, confirme no aparelho. Para o iPhone não pedir de novo, veja **Acessos no computador e nos aparelhos** na página **Agentes** ([Usar com o Claude](../claude/claude.md)).
<!--/mac-->
