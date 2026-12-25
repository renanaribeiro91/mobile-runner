# Receitas com o Claude

## Para que serve

**O que é:** pedidos prontos para copiar e colar numa conversa com o agente.

**Quando usar:** para reproduzir um bug, comparar antes e depois, testar um login, conferir a rede ou instalar uma versão.

## Antes de começar

- O Claude ligado ao Runner ([Usar com o Claude](claude.md)).
- O projeto cadastrado, com as variáveis do ambiente preenchidas ([Escolher ambiente](../projetos/ambientes.md)).

## Passos

Cada receita é um pedido para copiar e colar numa conversa com o agente. Troque os nomes (Loja, Pagamentos, a tela, o e-mail) pelos seus. Use o botão **Copiar** do bloco.

### Reproduzir um bug e juntar as evidências para o ticket

1. Cole o pedido abaixo. Resultado esperado: o agente roda o app, repete os passos, grava a tela, reúne logs e requisições e devolve o caminho da pasta de evidências, com `resumo.md`, `logs.md`, capturas e vídeo.

```text
Roda a Loja em homologação no emulador Android. Grava a tela, abre o carrinho, toca em Pagar e espera aparecer "Pedido confirmado". Se não aparecer, tira um print, abre a chamada que falhou por inteiro e junta as evidências com o título "Pagamento não confirma" e estas notas: carrinho com 2 itens, cartão de teste, toque em Pagar.
```

2. Cole no ticket o texto que o agente devolveu e anexe `resumo.md`, `capturas` e `videos`. Resultado esperado: quem recebe o ticket vê o vídeo, o print e o erro sem refazer nada. Não anexe `logs.md` nem `requisicoes`: neles o console e a rede vêm completos, sem máscara.

### Comparar antes e depois de uma mudança

1. Peça a primeira medida e, depois de editar o código, a segunda. Resultado esperado: o agente resume os dois momentos lado a lado e diz o que mudou. Com Live Reload, o app recarrega ao salvar.

```text
Roda a Loja em desenvolvimento no navegador, abre a tela de produtos e me dá um resumo da sessão: erros, chamadas com falha e quantas vezes a página carregou. Guarda o último id do log. Eu vou editar o código e aviso.
```

```text
Salvei a alteração. Espera a tela recarregar e faz o resumo só do que veio depois do id que você guardou. Compara com o anterior: sumiram erros? apareceu alguma chamada nova?
```

### Conferir as chamadas de analytics e de rede

1. Peça as chamadas filtradas por servidor. Resultado esperado: o agente lista método, status, duração e tamanho de cada chamada e abre por inteiro a que você pedir, com cabeçalhos e corpos.

```text
Na sessão da Loja no navegador, navega até a tela de produtos, abre o primeiro item e depois me mostra todas as chamadas para o servidor de analytics. Confere se o evento de visualização foi enviado uma vez só e abre o corpo dele.
```

```text
Mostra só as chamadas com status 400 ou maior, de qualquer servidor, e abre a primeira por inteiro.
```

### Testar um login

O agente digita as credenciais que você passar na conversa e não as guarda. O texto digitado não entra nem na linha de atividade dos logs. Mas o app envia a senha ao servidor, e a requisição de login aparece completa na aba **Rede**: não anexe os logs a um ticket sem revisar.

1. Cole o pedido com uma conta de teste. Resultado esperado: o agente preenche e envia o login, espera a tela seguinte e diz se entrou.

```text
Abre a Loja em homologação no navegador e faz login com o e-mail teste.ana@exemplo.com.br e a senha que vou te passar agora: Teste@1234. Espera aparecer "Olá, Ana". Se não aparecer, me diz o erro que o app mostrou e o status da chamada de login.
```

2. Use uma conta só para teste. Resultado esperado: nenhuma senha de produção passa pela conversa. Se a tela pedir a senha do próprio aparelho, o agente para e pede que você digite.

### Rodar no celular, no emulador ou no simulador

A palavra que você usa decide o aparelho:

| Você diz | O agente usa |
| --- | --- |
| "no celular físico", "no meu celular" | O Android conectado por cabo. Se houver mais de um, ele pergunta qual. |
| "no emulador" | O emulador Android; liga o primeiro disponível se nenhum estiver ligado. |
| Nada | O Runner escolhe: o primeiro aparelho já ligado, ou liga um emulador. |
<!--mac-->
| "no simulador" | O Simulador do iPhone. |
| "no iPhone" | O iPhone conectado, só quando você pede por ele. |
<!--/mac-->

1. Cole o pedido que combina com o que você quer. Resultado esperado: o agente diz qual aparelho escolheu e por quê, e a sessão aparece em **Sessões**.

```text
Roda a Loja em desenvolvimento no meu celular físico. O Pagamentos também tem que rodar do meu código.
```

```text
Roda a branch develop da Loja no emulador Android e me avisa quando a tela inicial carregar.
```

<!--mac-->
```text
Roda a Loja em desenvolvimento no simulador do iPhone e me mostra os erros de console.
```
<!--/mac-->

### Instalar uma versão sem abrir sessão

1. Peça a instalação de uma branch ou tag. Resultado esperado: o agente começa a instalação, acompanha a etapa e diz quando o app foi instalado. O app fica no aparelho e funciona sem o Runner.

```text
Instala a tag v1.4.0 da Loja em homologação no celular do meu colega, sem abrir sessão. Me avisa quando terminar.
```

2. Para um arquivo que você já tem, passe o caminho. Resultado esperado: o Runner pergunta a você na janela; depois do seu sim, o agente instala.

```text
Instala o arquivo /Users/ana/Downloads/loja-hml.apk no emulador.
```

### Rodar e investigar, passo a passo

1. Peça: "Rode a Loja em desenvolvimento no Android". Resultado esperado: o agente lista os aparelhos, planeja e relata as pendências, se houver. Sem pendências, inicia a sessão, que aparece em **Sessões**.
2. Peça: "A sessão deu certo? Resuma". Resultado esperado: o agente responde com o estado, a etapa, os erros do console e as requisições com falha.
3. Peça: "Abra a requisição que deu 500 por inteiro". Resultado esperado: o agente mostra cabeçalhos e corpos.
4. Peça: "Grave a tela, reproduza o toque em Confirmar, pare e junte as evidências com o título 'Pagamento não confirma'". Resultado esperado: o agente devolve o caminho da pasta pronta para o ticket.
5. Peça: "Pare a sessão". Resultado esperado: o estado em **Sessões** muda para **Parando** e depois **Parada**.

### Do zero até a prova, em uma frase

Peça o ciclo inteiro: "Prepare o que faltar, rode a branch `develop` da Loja em desenvolvimento no emulador Android, ache por que a tela de pagamento falha e junte as evidências." O agente segue esta sequência:

- confere o computador e instala o que o Runner instala (Java, Android SDK, emulador);
- olha branches, ambientes e plataformas, e deixa o emulador pronto;
- planeja; se sobrar pendência com instalação, resolve e planeja de novo; sem pendência, inicia;
- percorre a tela, lê console e rede, abre a chamada que falhou e, depois de você editar o código, compara o antes e o depois;
- captura, grava, monta a pasta de evidências e para a sessão ao terminar.

Cada mudança que o agente faz na sessão (toque, captura, gravação, evidência, parada) deixa uma linha em **Agentes** nos logs.

## Se der errado

### O agente parou no meio

Leia o que ele pediu: em geral falta um passo seu, como desbloquear o aparelho ou preencher uma variável. Faça e peça "continua".

### A tela não é a que a receita espera

Peça "lê a tela e me diz onde está". Depois diga o nome do botão ou da tela que você vê.

### Relacionados

- [O que pedir ao Claude](claude-ferramentas.md)
- [O que o agente lembra do app](telas-conhecidas.md)
- [Habilidades do Copiloto](copiloto.md)
