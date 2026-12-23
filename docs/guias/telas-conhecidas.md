# Telas conhecidas

## Para que serve

Guarda o que o agente já aprendeu sobre as telas do seu app: o **caminho** até um lugar e os **avisos** que aparecem no meio do uso. Na próxima vez ele chega direto, em um pedido só, sem procurar tudo de novo.

**Quando usar:** quando você pede sempre a mesma tela, ou quando um aviso como "Novidades da versão" atrapalha os testes.

| O que guarda | O que nunca guarda |
| --- | --- |
| O nome dos botões tocados e o texto que confirma a chegada | O que foi digitado, como senha e CPF |
| O texto do aviso e o botão que o fecha | Textos com números longos, e-mail ou o nome de quem usa o app |

Fica na pasta do Runner neste computador, separado por projeto. O código do app não muda.

## Antes de começar

- O projeto cadastrado ([Cadastrar projeto](cadastrar-projeto.md)).
- O Claude ligado ao Runner ([Usar com o Claude](claude.md)).
- Uma sessão rodando, para salvar ou usar um caminho.

## Passos

### Salvar um caminho

1. Peça ao Claude para ir até a tela e guardar: "Toca em Menu, depois em Favoritos, e salva este caminho como Meus favoritos". Resultado esperado: ele responde que o caminho foi salvo.
2. Abra **Projetos**, o projeto e a aba **Telas conhecidas**. Resultado esperado: em **Caminhos salvos** aparece **Meus favoritos**, com quantos passos tem e de que tela sai.

### Usar um caminho

1. Peça: "Vai para Meus favoritos". Resultado esperado: o Runner faz os passos de uma vez e diz em que tela parou. Se você já estava no meio do caminho, ele continua dali; se já estava lá, não toca em nada.

O Runner confere cada passo. Se o app mudou e um botão não existe mais, ele para, conta onde parou e marca o caminho com **O app mudou**. Peça para ir até lá de novo e salvar com o mesmo nome.

### Fechar um aviso sozinho

1. Na aba **Telas conhecidas**, preencha **Texto do aviso** e **Botão que fecha** e clique em **Adicionar aviso**. Resultado esperado: o aviso entra na lista, desligado.
2. Ligue **Fechar sozinho**. Resultado esperado: quando o agente estiver usando o app e o aviso aparecer, o Runner toca no botão e segue. A sessão registra "Fechou o aviso conhecido".

Quando é você que está tocando no app, o Runner não fecha nada.

### O que o Runner recusa

Botões que gravam, apagam, compram ou aceitam algo, como **Salvar**, **Excluir**, **Pagar**, **Confirmar** e **Aceitar**, não entram em caminho nem em aviso. Essas ações só acontecem quando você pede, na hora. Se um aviso ligado trouxer também um botão desses, o Runner não toca nele.

### Exemplo real

Bruno testa os favoritos da Loja todos os dias, e o app abre sempre com "Novidades da versão":

- Adiciona o aviso com o texto `Novidades da versão` e o botão `Agora não`, e liga **Fechar sozinho**. Resultado esperado: o aviso fica ligado na lista.
- Pede "Roda a Loja no Android e vai para Meus favoritos". Resultado esperado: o Runner fecha o aviso, toca em **Menu** e em **Favoritos** e responde:

```text
Os 2 passos deram certo.
1. Tocou no botão "Menu". A tela mudou. O esperado apareceu. Fechei o aviso conhecido "Novidades da versão". (1,4 s)
2. Tocou no botão "Favoritos". A tela mudou. O esperado apareceu. Título: "Favoritos". (0,9 s)
```

### Apagar

1. Clique na lixeira ao lado do caminho ou do aviso. Resultado esperado: ele sai da lista. Remover o projeto do Runner também tira tudo o que foi aprendido dele.

## Se der errado

### O caminho não foi salvo

A resposta diz o motivo. Os mais comuns: um passo digita um texto (salve só a parte depois dele), um passo toca num botão que grava, ou falta o texto que prova a chegada. Peça: "salva e confere que apareceu Favoritos".

### “A tela de agora não faz parte do caminho”

O app está numa tela por onde o caminho não passa. Volte para a tela de onde ele sai, que aparece na lista, e peça de novo.

### O aviso não fecha

Confira se **Fechar sozinho** está ligado e se o nome do botão é igual ao da tela. O aviso também fica aberto quando tem um botão que grava, apaga, compra ou aceita algo.

### Relacionados

- [Usar com o Claude](claude.md)
- [Habilidades do Copiloto](copiloto.md)
- [Cadastrar projeto](cadastrar-projeto.md)
