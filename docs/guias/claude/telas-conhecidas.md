# O que o agente lembra do app

## Para que serve

Guarda o que o agente já aprendeu sobre as telas do seu app: o **caminho** até um lugar e os **avisos** que aparecem no meio do uso. Na próxima vez ele chega direto, em um pedido só, sem procurar tudo de novo.

**Quando usar:** quando você pede sempre a mesma tela, ou quando um aviso como "Novidades da versão" atrapalha os testes.

| O que guarda | O que nunca guarda |
| --- | --- |
| O nome dos botões tocados e o texto que confirma a chegada | O que foi digitado, como senha e CPF |
| O texto do aviso e o botão que o fecha | Textos com números longos, e-mail ou o nome de quem usa o app |

Fica na pasta do Runner neste computador, separado por projeto. O código do app não muda.

## Antes de começar

- O projeto cadastrado ([Cadastrar projeto](../projetos/cadastrar-projeto.md)).
- O Claude ligado ao Runner ([Usar com o Claude](claude.md)).
- Uma sessão rodando, para salvar ou usar um caminho.

## Passos

### Salvar um caminho

1. Peça ao Claude para ir até a tela e guardar: "Toca em Menu, depois em Favoritos, e salva este caminho como Meus favoritos". Resultado esperado: ele responde que o caminho foi salvo.
2. Para conferir, pergunte: "Quais caminhos salvos a Loja tem?". Resultado esperado: ele lista **Meus favoritos**, com quantos passos tem e de que tela sai.

### Usar um caminho

1. Peça: "Vai para Meus favoritos". Resultado esperado: o Runner faz os passos de uma vez e diz em que tela parou. Se você já estava no meio do caminho, ele continua dali; se já estava lá, não toca em nada.

O Runner confere cada passo. Se o app mudou e um botão não existe mais, ele para, conta onde parou e marca o caminho como desatualizado. Peça para ir até lá de novo e salvar com o mesmo nome.

### Fechar um aviso sozinho

1. Peça: "Quando aparecer Novidades da versão, fecha em Agora não". Resultado esperado: o agente guarda o aviso, ainda desligado, e pergunta se você quer ligá-lo.
2. Responda que sim. Resultado esperado: quando o agente estiver usando o app e o aviso aparecer, o Runner toca no botão e segue. A sessão registra "Fechou o aviso conhecido".

Quando é você que está tocando no app, o Runner não fecha nada.

### O que o Runner recusa

Botões que gravam, apagam, compram ou aceitam algo, como **Salvar**, **Excluir**, **Pagar**, **Confirmar** e **Aceitar**, não entram em caminho nem em aviso. Essas ações só acontecem quando você pede, na hora. Se um aviso ligado trouxer também um botão desses, o Runner não toca nele.

### Exemplo real

Bruno testa os favoritos da Loja todos os dias, e o app abre sempre com "Novidades da versão":

- Pede "Fecha sozinho o aviso Novidades da versão, no botão Agora não". Resultado esperado: o agente responde que o aviso está ligado.
- Pede "Roda a Loja no Android e vai para Meus favoritos". Resultado esperado: o Runner fecha o aviso, toca em **Menu** e em **Favoritos** e responde:

```text
Os 2 passos deram certo.
1. Tocou no botão "Menu". A tela mudou. O esperado apareceu. Fechei o aviso conhecido "Novidades da versão". (1,4 s)
2. Tocou no botão "Favoritos". A tela mudou. O esperado apareceu. Título: "Favoritos". (0,9 s)
```

### Apagar

1. Peça: "Apaga o caminho Meus favoritos" ou "Esquece o aviso Novidades da versão". Resultado esperado: o agente responde com a lista, já sem ele. Remover o projeto do Runner também tira tudo o que foi aprendido dele.

## Se der errado

### O caminho não foi salvo

A resposta diz o motivo. Os mais comuns: um passo digita um texto (salve só a parte depois dele), um passo toca num botão que grava, ou falta o texto que prova a chegada. Peça: "salva e confere que apareceu Favoritos".

### “A tela de agora não faz parte do caminho”

O app está numa tela por onde o caminho não passa. Volte para a tela onde ele começa e peça de novo.

### O aviso não fecha

Pergunte "Quais avisos a Loja tem?" e confira se ele está ligado e se o nome do botão é igual ao da tela. O aviso também fica aberto quando tem um botão que grava, apaga, compra ou aceita algo.

### Relacionados

- [Usar com o Claude](claude.md)
- [Habilidades do Copiloto](copiloto.md)
- [Cadastrar projeto](../projetos/cadastrar-projeto.md)
