# Espelhar celulares

## Para que serve

Mostra no Runner a tela de até dois celulares de verdade, lado a lado. Não precisa de projeto cadastrado nem de sessão: serve para qualquer app que esteja no celular.

**Quando usar:** para apresentar um app numa reunião, comparar dois celulares ou gravar um vídeo só com os dois.

| Você quer | Use |
| --- | --- |
| Mostrar, comparar ou gravar o que está no celular | **Espelhamento** |
| Rodar um projeto, tocar pela tela do Runner e ler logs e rede | Uma sessão ([Acompanhar o aparelho ao vivo](ver-aparelho-no-runner.md)) |

No Espelhamento você só vê: os toques são feitos no próprio celular. Emulador não aparece aqui, porque ele já tem a tela no computador.

## Antes de começar

- Na primeira vez, o celular precisa liberar este computador. Estar no mesmo Wi-Fi não basta. Depois de liberado, se ele não aparecer pelo Wi-Fi, desbloqueie a tela: bloqueado, ele pode não responder. Em **Preparar um Android**, a própria página mostra os passos: uma vez com cabo, marcando **Sempre permitir**; depois ele funciona também pelo Wi-Fi ([Executar no Android](../rodar/android.md)).
- Funciona pelo cabo ou pelo Wi-Fi, na mesma rede do computador.
- No Wi-Fi, o Runner mantém a conexão do Android acordada enquanto a tela dele está aberta, para o toque responder na hora. Nenhum ajuste do celular muda. Se a rede piorar, a imagem fica mais leve e volta à qualidade melhor sozinha.
- Pode ligar ou tirar o cabo no meio: a imagem troca de caminho sozinha, no mesmo lugar da tela. Minimizar a janela, ir para outro programa ou para outra aba do Runner por até um minuto não interrompe a imagem. No Android, isso vale com a **Depuração por Wi-Fi** também ligada e autorizada; sem ela, a imagem volta quando o cabo voltar.
<!--mac-->
- No iPhone, siga **Preparar um iPhone** na primeira vez. O jeito de ver depende de como ele está ligado, e o Runner escolhe sozinho:

| iPhone | Como a tela aparece | Quantos juntos |
| --- | --- | --- |
| iOS 27 ou mais novo, com cabo ou no mesmo Wi-Fi | Direto, com um clique em **Espelhar**. Na primeira vez depois de ligar o iPhone, o Runner pode colocar nele o componente de desenvolvimento da Apple, o mesmo que o Xcode usa, e a tela demora mais. Ele sai quando o iPhone reinicia. | Até dois |
| Mais antigo, no cabo | Direto pelo macOS, sem instalar nada. | Até dois |
| Mais antigo, sem cabo, no mesmo Wi-Fi | Ao vivo, como numa TV: você escolhe o Runner em **Espelhar Tela**, no próprio iPhone, e a tela entra sozinha ([passos](#ver-um-iphone-sem-cabo)). Não instala nada. | Até dois |

- Na primeira vez pelo cabo, o macOS pede a permissão de **Câmera**. É o nome que a Apple dá a ver a tela do iPhone; a câmera do Mac não é usada.
<!--/mac-->
- Ligue o **Não Perturbe** no celular. O que aparece nele aparece no Runner, e isso inclui as suas notificações.

## Passos

### Colocar um celular na tela

1. Abra **Espelhamento** no menu. Resultado esperado: a lista mostra os celulares que este computador vê agora, por cabo ou Wi-Fi. O que ainda precisa de um passo no próprio celular diz qual é.
2. Clique no celular que mostra **Espelhar**. Resultado esperado: a tela dele aparece, com o nome e **Ao vivo**, seguido de **USB** ou **Wi-Fi**.
3. Para ver outro junto, clique em **Espelhar** no espaço ao lado. Resultado esperado: os dois ficam da mesma altura, cada um na própria proporção.

### Celulares salvos

Um celular que você já espelhou e que não está ao alcance agora, porque está sem cabo, em outra rede, desligado ou em modo avião, fica em **Salvos**, com **Fora de alcance**. Não é um erro. Quando ele volta, sobe para a lista sozinho. A troca leva alguns segundos.

- Clique nele para ver como trazê-lo de volta.
- **Esquecer** tira o celular dos salvos. Ele continua liberado para este computador e, se você o espelhar de novo, volta a ser salvo.
- Um celular que nunca foi espelhado aqui só aparece enquanto está ao alcance.

Se o problema for deste computador, como estar sem rede local ou com o firewall bloqueando, a página diz isso uma vez, acima dos salvos.

<!--mac-->
### Ver um iPhone sem cabo

Com iOS 27 ou mais novo, clique em **Espelhar**: não há nada a fazer no iPhone. Os passos abaixo são para um iPhone mais antigo.

1. Abra **Espelhamento** no menu. Resultado esperado: o iPhone aparece na lista com **abre pelo Espelhar Tela do iPhone**. Os passos, com o nome para escolher, ficam em **Ver o iPhone sem cabo**.
2. No iPhone, abra a **Central de Controle** e toque em **Espelhar Tela**. Resultado esperado: o iPhone mostra a lista de telas da rede.
3. Escolha **Mobile Runner**. Se outra pessoa já usa o Runner no mesmo Wi-Fi, o seu aparece com um número, como **Mobile Runner 2**, e os passos na tela dizem qual é. Resultado esperado: a tela do iPhone entra sozinha no Espelhamento, com **Ao vivo**.

Num iPhone mais antigo, só ele mesmo começa, por isso ele não tem o botão **Espelhar** sem cabo. Para parar, toque em **Espelhar Tela** e em **Parar Espelhamento**, no iPhone. O **X** tira a tela do Runner; enquanto o iPhone continuar ligado a ele, por até cinco minutos com a página fechada, o botão **Espelhar** a traz de volta na hora. Enquanto espelha, o som do iPhone não toca nele nem no computador.
<!--/mac-->

**Trocar os lados** inverte a ordem. O **X** ao lado do nome tira só aquele celular. Se você girar o celular, a imagem gira junto.

### Apresentar

1. Clique em **Apresentar**. Resultado esperado: ficam só os celulares, com os nomes e o fundo limpo.
2. Aperte **Esc** ou clique em **Sair (Esc)**. Resultado esperado: os botões e a lista voltam, com os celulares no mesmo lugar.

O computador não apaga a tela enquanto há um celular espelhado.

### Capturar e gravar

1. Clique em **Capturar**. Resultado esperado: aparece **Salvo em**, com a pasta e o botão **Mostrar na pasta**. É uma imagem só, com os celulares lado a lado e o nome de cada um.
2. Clique em **Gravar**, use os celulares e clique em **Parar gravação**. Resultado esperado: um vídeo só, com os dois. Ele não tem som.

O vídeo pede pelo menos 5 GB livres no disco. O passo a passo em texto só existe na gravação de uma sessão, porque depende dos logs do app.

### Exemplo real

Ana vai mostrar o novo carrinho da Loja num Galaxy e num Pixel:

- Liga o Galaxy pelo cabo; o Pixel já está na mesma rede Wi-Fi. Resultado esperado: os dois aparecem na lista.
- Clica em **Espelhar** nos dois e em **Gravar**. Resultado esperado: o botão passa a mostrar **Parar gravação** e o tempo.
- Clica em **Apresentar**, mostra a compra nos celulares, volta com **Esc** e clica em **Parar gravação**. Resultado esperado: um arquivo `espelhamento-gravacao` com a data e a hora, pronto para anexar.

### Pedir ao Claude

"Espelha o celular Android", "grava os celulares espelhados", "tira uma foto dos celulares espelhados". O Runner abre a página e faz o mesmo que os botões ([Usar com o Claude](../claude/claude.md)).

## Se der errado

### O celular não aparece na lista

Se é a primeira vez dele neste computador, abra os passos que ficam abaixo da lista. Se já funcionou antes, ele está em **Salvos** e volta sozinho quando fica ao alcance: confira o cabo (alguns só carregam), desbloqueie o celular e clique em **Procurar de novo**. Pelo Wi-Fi, confira se os dois estão na mesma rede e se ela deixa um aparelho falar com o outro; redes de visitantes costumam bloquear.

<!--mac-->
### “O Runner não encontrou este iPhone”

O Mac deixou de enxergar o iPhone, pelo cabo e pelo Wi-Fi. Desbloqueie o iPhone, confira se ele está na mesma rede do Mac ou conecte o cabo: a imagem volta sozinha.

### “O macOS ainda não deixou o Mobile Runner ver a tela do iPhone pelo cabo”

Abra **Ajustes do Sistema**, **Privacidade e Segurança**, **Câmera** e ligue **Mobile Runner**.

### “Há dois iPhones com o mesmo nome no cabo”

O macOS só informa o nome. Mude o nome de um deles em **Ajustes**, **Geral**, **Sobre**, ou deixe só um no cabo.
<!--/mac-->

<!--mac-->
### O Mobile Runner não aparece em Espelhar Tela

O nome só aparece no iPhone enquanto o **Espelhamento** ou uma sessão dele está aberta no Runner, e o iPhone está na lista com **abre pelo Espelhar Tela do iPhone**. Confira se o iPhone e o Mac estão no mesmo Wi-Fi e se o Mobile Runner está ligado em **Ajustes do Sistema › Privacidade e Segurança › Rede Local**. Se o macOS perguntar se o Mobile Runner pode aceitar conexões de entrada, permita. Redes de visitantes costumam bloquear; nelas, use o cabo.

### O iPhone não conecta, ou aparece no lugar do outro

O Runner reconhece o iPhone pelo nome e só aceita os que estão na lista ou numa sessão aberta. Com dois iPhones de mesmo nome, mude o nome de um em **Ajustes**, **Geral**, **Sobre**.
<!--/mac-->

### “Reconectando ao celular…” não sai da tela

O cabo soltou, o Wi-Fi caiu, o celular saiu da rede ou está bloqueado. O lugar dele continua guardado e o Runner tenta de novo sozinho. O outro celular não é afetado.

### A imagem parou e apareceu Tentar de novo

O Runner não conseguiu continuar sozinho. Leia o motivo na tela, resolva no celular e clique em **Tentar de novo**, ou conecte o cabo.

### Partes da tela ficam pretas

Alguns apps, como os de banco e de vídeo, proíbem a cópia da tela. É proteção do próprio app, e o Runner não a contorna.

### Relacionados

- [Acompanhar o aparelho ao vivo](ver-aparelho-no-runner.md)
- [Gerenciar sessões](sessoes-e-aparelhos.md)
