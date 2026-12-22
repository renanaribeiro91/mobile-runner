# Acompanhar o aparelho ao vivo

## Para que serve

Mostra, dentro do Runner e ao lado dos logs, a tela do aparelho de uma sessão em execução. Isso existe para você ver o app, e ler o que ele registra, sem olhar para dois lugares. No Android você toca e digita na própria imagem.

Também dá para capturar imagens e gravar a tela em vídeo, para anexar a um ticket ou a um relato de bug.

**Quando usar:** para reproduzir um bug com a tela e os logs lado a lado, ou para gravar o que aconteceu e anexar ao ticket.

| Botão | O que faz |
| --- | --- |
| Ícone **Capturar a tela** | Salva uma imagem PNG da tela agora. |
| Ícone **Gravar a tela** | Começa um vídeo da tela. O mesmo ícone vira **Parar gravação**, com um ponto vermelho e o tempo. |
| **Reconectar** | Pede a imagem de novo quando a transmissão cai. |
| Seta de **Elementos** (aba **Inspetor**) | Como no Chrome: passe o mouse na imagem para ver o contorno do elemento e clique para achá-lo em **Elementos**. |

## Antes de começar

- Uma sessão em execução num aparelho, com o app já aberto ([Executar no Android](android.md)). Sessões do navegador não têm painel de aparelho.
<!--mac-->
- Para iPhone e simulador, [Executar no iPhone e simulador](iphone-e-simulator.md).
<!--/mac-->
- Para gravar vídeo, o disco precisa ter pelo menos 5 GB livres. O Runner confere quando você clica em **Gravar**, antes de começar. **Capturar** (imagem) e **Salvar logs** só precisam de espaço para o próprio arquivo.

## Passos

### Ver a tela

1. Abra **Sessões** e selecione a sessão em execução. Resultado esperado: o painel do aparelho aparece ao lado dos logs. A barra abaixo da tela tem as teclas do aparelho e, depois de um traço, os ícones **Capturar a tela** e **Gravar a tela**; passe o mouse para ler a dica. A barra aparece também quando o toque não está liberado.
2. Leia o cabeçalho do painel. Resultado esperado: ele traz o nome do aparelho e, ao lado, o tipo (**Emulador** ou **Aparelho físico**) e, quando o Runner consegue ler, a versão do sistema, como `Emulador · Android 14`.
3. No Android, espere a imagem. Resultado esperado: o selo do painel passa de **Conectando…** para **Ao vivo**. O Runner só envia a imagem enquanto o painel está visível na janela, para poupar o computador.
<!--mac-->
4. No simulador ou num iPhone de verdade, abra a sessão. Resultado esperado: com **Controle pelo agente** desligado, o simulador mostra a tela só para ver (tocar nela avisa “No iPhone, o toque por aqui usa o controle do aparelho: ligue Controle pelo agente nesta sessão — ou use a janela do Simulador.”) e o iPhone de verdade mostra “Controle desligado: use o app no próprio iPhone. Ligue Controle pelo agente para ver e tocar por aqui.” Ligue **Controle pelo agente** na sessão e, quando ele ficar **Ligado**, a imagem passa a ser a do controle e você toca nela.
<!--/mac-->

### Usar o aparelho pela imagem

Clique na imagem antes de digitar, para o teclado do computador falar com ela.

- Um clique é um toque. Arrastar desliza. A roda do mouse também desliza a tela.
- No teclado, letras, números e símbolos sem acento vão para o aparelho. **Enter** confirma, **Backspace** apaga e **Esc** volta.
- Abaixo da imagem ficam os botões **Voltar**, **Início** e **Apps recentes**, que fazem o papel dos botões do aparelho.
<!--mac-->
- No iPhone e no simulador fica só **Início**, e **Esc** não tem efeito.
<!--/mac-->

Letras com acento, como `ç` e `ã`, não são enviadas pelo teclado do computador. Para escrevê-las, use o teclado do próprio aparelho.

### Capturar a tela

1. Clique em **Capturar a tela**. Resultado esperado: aparece **Salvo em** com a pasta `recordings` e o botão **Mostrar na pasta**. A imagem é um PNG chamado projeto, branch, `captura` e a data e hora.

### Gravar a tela

1. Clique em **Gravar a tela**. Resultado esperado: o ícone passa a mostrar um ponto vermelho com o tempo decorrido (dica **Parar gravação**), e o painel mostra "Gravando" com o tempo.
2. Reproduza o cenário no aparelho e clique em **Parar gravação** (o mesmo ícone). Resultado esperado: aparece **Salvando gravação…** e, depois, **Salvo em** com a pasta e o botão **Mostrar na pasta**; o aviso some depois de alguns segundos. O vídeo não tem som e vem em MP4 ou WebM, conforme o computador.

O arquivo fica na pasta `recordings`, dentro da pasta de dados do Runner, com o nome começando pelas 8 primeiras letras do identificador da sessão. Quando a gravação termina, a pasta abre sozinha mostrando o arquivo.

Só uma gravação por vez roda em cada sessão. Para reunir o resumo, os logs e as requisições da sessão numa pasta pronta para o ticket, peça ao Claude ([Usar com o Claude](claude.md)).

Na barra acima da tela, **Voltar**, **Avançar**, **Recarregar** e **Endereço do app** mexem na página do app, como num navegador ([Executar no navegador](navegador.md)).

### Exemplo real

Você testa a tela de pagamento de `loja-web` no emulador e precisa do vídeo para o ticket:

- Com a sessão em execução, espere o selo **Ao vivo** no painel do aparelho. Resultado esperado: a tela do emulador aparece ao lado dos logs.
- Toque no botão de pagamento e clique em **Gravar a tela**. Resultado esperado: o ícone passa a mostrar o ponto vermelho com o tempo decorrido.
- Clique no mesmo ícone (**Parar gravação**). Resultado esperado: aparece **Salvo em** com a pasta `recordings` e o botão **Mostrar na pasta**. O arquivo se chama projeto, branch, `gravacao` e a data e hora.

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

### “A gravação não gerou vídeo.”

Confira se o aparelho continua conectado e grave de novo.

### O aparelho está bloqueado

Desbloqueie a tela: a sessão espera e abre o app sozinha ([O que o Runner faz](o-que-o-runner-faz.md)).
<!--mac-->

### O painel do iPhone mostra um erro em vez da imagem

Leia o motivo no painel e clique em **Reconectar** depois de resolver. Em geral é o iPhone bloqueado ou pedindo o código: desbloqueie e confirme. Para o iPhone não pedir de novo, veja **Acessos no Mac e nos aparelhos** na página **Agentes** ([Usar com o Claude](claude.md)).
<!--/mac-->
