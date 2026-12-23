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

- No Android, ligue a **Depuração USB** nas opções do desenvolvedor do celular. Na primeira vez, o celular pergunta se confia neste computador: aceite.
- Funciona pelo cabo ou pelo Wi-Fi. Pelo Wi-Fi, o celular precisa já ter sido autorizado e estar na mesma rede do computador.
<!--mac-->
- No iPhone, desbloqueie, toque em **Confiar** e ligue o **Modo de Desenvolvedor**. O Runner usa a sua conta Apple do Xcode para mostrar a tela; a primeira vez demora mais, porque ele prepara o iPhone.
- Para mostrar um iPhone, deixe ligada a chave **Automatizador do iPhone**, no alto da página. Ela vale só para o Espelhamento; o que é o automatizador e a chave geral estão em [Usar com o Claude](claude.md).
- Pelo Wi-Fi, um iPhone que estava parado pode levar cerca de um minuto para mostrar a primeira imagem. Funciona com a VPN ligada.
- Sem conta Apple no Xcode, o Runner mostra um iPhone por vez, pelo app iPhone Mirroring do macOS.
<!--/mac-->
- Ligue o **Não Perturbe** no celular. O que aparece nele aparece no Runner, e isso inclui as suas notificações.

## Passos

### Colocar um celular na tela

1. Abra **Espelhamento** no menu. Resultado esperado: a lista mostra os celulares encontrados. O que ainda não está pronto diz o que falta.
2. Clique no celular que mostra **Espelhar**. Resultado esperado: a tela dele aparece, com o nome e **Ao vivo**, seguido de **USB** ou **Wi-Fi**.
3. Para ver outro junto, clique em **Espelhar** no espaço ao lado. Resultado esperado: os dois ficam da mesma altura, cada um na própria proporção.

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

"Espelha o celular Android", "grava os celulares espelhados", "tira uma foto dos celulares espelhados". O Runner abre a página e faz o mesmo que os botões ([Usar com o Claude](claude.md)).

## Se der errado

### O celular não aparece na lista

Confira o cabo (alguns só carregam), desbloqueie o celular e clique em **Procurar de novo**. Pelo Wi-Fi, confira se os dois estão na mesma rede e se ela deixa um aparelho falar com o outro; redes de visitantes costumam bloquear.

<!--mac-->
### “O Runner não encontrou este iPhone”

O Mac deixou de enxergar o iPhone, pelo cabo e pelo Wi-Fi. Desbloqueie o iPhone, confira se ele está na mesma rede do Mac, ou conecte o cabo, e clique em **Tentar de novo**.
<!--/mac-->

### “Conexão perdida. A imagem volta sozinha.”

O cabo soltou, o Wi-Fi caiu ou o celular saiu da rede. O lugar dele continua guardado e o Runner tenta de novo sozinho. O outro celular não é afetado.

### A imagem parou e apareceu Tentar de novo

O Runner tentou algumas vezes e o celular não entregou imagem. Leia o motivo na tela, desbloqueie o celular e clique em **Tentar de novo**.

### Partes da tela ficam pretas

Alguns apps, como os de banco e de vídeo, proíbem a cópia da tela. É proteção do próprio app, e o Runner não a contorna.

### Relacionados

- [Acompanhar o aparelho ao vivo](ver-aparelho-no-runner.md)
- [Gerenciar sessões](sessoes-e-aparelhos.md)
