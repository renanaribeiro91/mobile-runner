# Habilidades do Copiloto

## Para que serve

**O que é:** o Runner Copiloto ensina o Claude a trabalhar com o seu app: rodar, investigar, validar, corrigir e juntar as provas. São sete habilidades, uma para cada tipo de pedido.

**Quando usar:** sempre que quiser pedir algo sobre o app em vez de fazer à mão.

Você não precisa decorar nomes. Peça com as suas palavras, e o agente escolhe a habilidade.

### Qual habilidade faz o quê

| Você quer | Peça assim | Habilidade |
| --- | --- | --- |
| Rodar o app, ir a uma tela, tocar ou digitar | "Roda a loja no Android e abre o carrinho." | `operar` |
| Descobrir por que algo deu errado | "O total do carrinho não atualiza, investiga." | `investigar` |
| Conferir um caminho inteiro do app | "Valida o card LOJA-123 no navegador." | `validar` |
| Ver o que está dentro do app | "O que tem no armazenamento depois de abrir?" | `depurar` |
| Mudar o código e provar que resolveu | "Corrige o total do carrinho e prova." | `corrigir-codigo` |
| Cumprir uma lista de critérios | "Executa esta spec." (com o texto ou o arquivo) | `executar-spec` |
| Fechar o trabalho com o material do ticket | "Monta as evidências para o ticket." | `evidencias` |

Para escolher você mesmo, digite `/` no Claude Code e o nome com o prefixo, como `/runner-copiloto:validar`.

### O que vale para todas

- **Regra de negócio:** antes de corrigir ou reprovar, o agente diz qual é o comportamento certo e de onde tirou: o que você enviou, os documentos do projeto ou o lugar onde a sua empresa guarda as regras, seja qual for a ferramenta, desde que o Claude tenha acesso a ela. Sem acesso, cole o texto. O código mostra como o app faz hoje, não o que é certo. Se ninguém escreveu a regra, ou se duas fontes se contradizem, ele pergunta.
- **Falha que não é do app:** servidor fora do ar, massa vencida ou código por SMS deixam o passo como não verificado, com a causa, e não como reprovado.
- **Prova:** toda conclusão aponta para uma captura, uma linha de log, uma requisição ou uma ação do Store.
- **Não verificado:** o que o agente não conferiu aparece com esse nome, em vez de ficar escondido.
- **Seu código:** só `corrigir-codigo` muda arquivos do app, e só quando você pede. Commit e push também só a pedido.
- **Outros repositórios:** o agente não supõe que você tem o código do servidor. Ele prova pela requisição e, se precisar do código, pergunta.

## Antes de começar

- O Claude Code conectado ao Runner ([Usar com o Claude](claude.md)).
- O Copiloto instalado: em **Agentes**, passo **Runner Copiloto (opcional)**, botão **Instalar**. Depois, abra uma conversa nova no Claude Code.
- O projeto cadastrado ([Cadastrar projeto](../projetos/cadastrar-projeto.md)).
- Para o agente ler um card do Jira ou do Octane, o seu Claude precisa ter acesso a esse sistema. Sem acesso, cole o texto do card ou aponte um arquivo `.md`.

## Passos

1. Diga o que quer e onde: o projeto, a plataforma e, se importar, o ambiente. Resultado esperado: o agente usa a sessão que já está aberta ou inicia uma, e diz qual é.
2. Responda se ele perguntar algo, como qual aparelho usar. Resultado esperado: a pergunta vem com as opções para escolher.
3. Leia a resposta. Resultado esperado: ela segue o formato dos exemplos abaixo, com a prova e o que não foi verificado.
4. Peça as evidências, se for registrar em um ticket. Resultado esperado: uma pasta com o resumo, as capturas e os vídeos, e um texto pronto para colar.

### Exemplos de resposta

Os exemplos usam um app fictício, a `loja-web`. O conteúdo é inventado; o formato é o que as habilidades seguem.

#### `operar`: rodar e mexer no app

Pedido: "Roda a loja no navegador e abre o carrinho."

> O carrinho está aberto na sessão da loja-web, no navegador, em Homologação. A tela mostra 1 item, total de R$ 40,00 e o botão Finalizar compra habilitado.

#### `investigar`: descobrir a causa

Pedido: "O total do carrinho não atualiza, investiga."

> - **Causa:** o app envia a quantidade como texto (`"2"`), o servidor só aceita número e recusa a conta. A tela fica com o total antigo.
> - **Tipo:** defeito.
> - **Onde no código:** `src/app/carrinho/carrinho.service.ts:48`.
> - **Como reproduzir:** 1. Abrir o carrinho com 1 item. 2. Tocar em Aumentar quantidade.
> - **Prova:** sessão `3f2a9c1e`, requisição `0mxqh2k9a-3c` (`POST 500 /carrinho/total`) e captura das 14:02.
> - **Não verificado:** no celular.
> - **Próximo passo:** enviar a quantidade como número. Quer que eu corrija?

#### `validar`: conferir um caminho inteiro

Pedido: "Valida o card LOJA-123 no navegador."

> **Resultado:** reprovado, 3 de 5 passos conferidos com sucesso.
>
> | Passo | Esperado | Obtido | Prova |
> | --- | --- | --- | --- |
> | Abrir o carrinho | 1 item e total de R$ 40,00 | Igual ao esperado | Captura 14:01 |
> | Aumentar a quantidade | Total de R$ 80,00 | Continuou R$ 40,00 | Captura 14:02 e requisição `0mxqh2k9a-3c` |
> | Remover o item | Carrinho vazio | Igual ao esperado | Captura 14:03 |
> | Voltar para a loja | Lista de produtos | Igual ao esperado | Captura 14:04 |
>
> **Não verificado:** finalizar a compra, porque o card não traz um usuário de teste.
>
> **Relatório:** `~/.mobile-runner/evidence/2026-12-16-3f2a9c1e/resumo.md`, pronto para enviar.

#### `depurar`: olhar por dentro

Pedido: "O que tem no armazenamento depois de abrir o carrinho?"

> - **Achado:** o carrinho guardado tem 1 item, mas a quantidade está como texto.
> - **Onde:** localStorage, chave `carrinho`, campo `itens[0].quantidade`.
> - **Prova:** sessão `3f2a9c1e`, leitura do Armazenamento às 14:06.
> - **Não verificado:** o Store, porque este app não usa um que o Runner reconheça.

#### `corrigir-codigo`: mudar e provar

Pedido: "Corrige o total do carrinho e prova."

> - **Regra:** o total é preço vezes quantidade (card LOJA-214, seção "Carrinho").
> - **Mudança:** `src/app/carrinho/carrinho.service.ts:48`, a quantidade agora vai como número.
> - **Antes:** `POST 500 /carrinho/total`, total parado em R$ 40,00 (requisição `0mxqh2k9a-3c`, captura das 14:02).
> - **Depois:** `POST 200 /carrinho/total`, total de R$ 80,00 (requisição `0mxqj71fd-1b`, captura das 14:21).
> - **Testes:** os 12 do carrinho passaram.
> - **Não verificado:** no celular. Nada foi enviado ao repositório.

#### `executar-spec`: cumprir critérios

Pedido: "Executa esta spec", com três critérios.

> **Resultado:** 2 de 3 critérios com prova.
>
> | Critério | Situação | Prova |
> | --- | --- | --- |
> | O total muda ao aumentar a quantidade | Cumprido | Captura 14:21 |
> | O total muda ao remover um item | Cumprido | Captura 14:22 |
> | O total aparece no recibo | Não verificado | Nenhuma |
>
> **Não verificado:** o recibo só aparece depois de uma compra, e falta um usuário de teste.
>
> **Relatório:** `~/.mobile-runner/evidence/2026-12-16-3f2a9c1e/resumo.md`, pronto para enviar.

Enquanto houver critério sem prova, o Copiloto não deixa o agente dar o trabalho como pronto. A lista fica na pasta de dados do Runner, nunca na pasta do app.

#### `evidencias`: material para o ticket

Pedido: "Monta as evidências para o ticket."

> - **Pasta:** `~/.mobile-runner/evidence/2026-12-16-3f2a9c1e`, com o resumo, 2 capturas e 1 vídeo.
> - **Texto para o ticket:** pronto para colar (o exemplo inteiro está logo abaixo).
> - **Antes de anexar:** use `resumo.md`, `capturas/` e `videos/`. Os outros arquivos trazem o tráfego completo do app.

O texto do ticket sai assim, e também fica salvo em `ticket.md`:

```text
LOJA-123: total do carrinho não atualiza

Reprovado: 1 de 3 passos conferidos com sucesso
- Abrir o carrinho: aprovado (capturas/2026-12-16T17-01-50-117Z.png)
- Aumentar a quantidade: reprovado. Esperado: Total: R$ 80,00. Obtido: Passo 1: não apareceu "Total: R$ 80,00"; 1 chamada falhou (capturas/2026-12-16T17-02-14-417Z.png)
- Pagar no Android: não verificado

Onde foi testado
- Projeto: loja-web
- Branch: feature/carrinho
- Commit: 9b1c4de07a52f3b86e1d4c90aa7f2b3c5d6e8f01
- Ambiente: Homologação (hml)
- Plataforma: Navegador
- Início: 16 de dezembro de 2026 às 13:58:02
- Fim: em andamento

O que foi feito
O servidor recusa a quantidade enviada como texto.

O que o Runner registrou
Erros:
- 14:02:11.334 · Não foi possível recalcular o total
Chamadas que falharam:
- 14:02:11.310 · POST api.loja.exemplo/carrinho/total: resposta 500

Anexos
- capturas/2026-12-16T17-01-50-117Z.png
- capturas/2026-12-16T17-02-14-417Z.png
- videos/2026-12-16T17-01-30-002Z.mp4
- resumo.md
```

O `resumo.md` dessa pasta fica assim:

```md
# LOJA-123: total do carrinho não atualiza

**Reprovado: 1 de 3 passos conferidos com sucesso**

| Passo | Resultado | Esperado | Obtido | Tempo | Prova |
| --- | --- | --- | --- | --- | --- |
| Abrir o carrinho | Aprovado | Total: R$ 40,00 | Igual ao esperado | 1,2 s | [print](capturas/2026-12-16T17-01-50-117Z.png) |
| Aumentar a quantidade | Reprovado | Total: R$ 80,00 | Passo 1: não apareceu "Total: R$ 80,00"; 1 chamada falhou | 5,3 s | [print](capturas/2026-12-16T17-02-14-417Z.png) |
| Pagar no Android | Não verificado | — | — | — | — |

## Onde foi testado

- Projeto: loja-web
- Branch: feature/carrinho
- Commit: 9b1c4de07a52f3b86e1d4c90aa7f2b3c5d6e8f01
- Ambiente: Homologação (hml)
- Plataforma: Navegador
- Início: 16 de dezembro de 2026 às 13:58:02
- Fim: em andamento
- Estado: Em execução
- Gerado em: 16 de dezembro de 2026 às 14:10:00

## Notas

O servidor recusa a quantidade enviada como texto.

## Resumo

- 6 linhas: 1 erro, 2 requisições (1 com falha), 0 no console, 3 ações do agente.

## Erros

- 14:02:11.334 · console · Não foi possível recalcular o total

## Arquivos

- capturas/2026-12-16T17-01-50-117Z.png
- capturas/2026-12-16T17-02-14-417Z.png
- videos/2026-12-16T17-01-30-002Z.mp4
- requisicoes/ (2 arquivos)
- logs.md
- resumo.md
- ticket.md
```

### O que há na pasta de evidências

| Arquivo | O que traz | Pode ir no ticket? |
| --- | --- | --- |
| `ticket.md` | O texto pronto para colar: o resultado, cada passo conferido, onde foi testado, o que foi feito, erros, chamadas que falharam e a lista de anexos. CPF, telefone e e-mail saem cobertos | Cole o texto na descrição |
| `resumo.md` | O relatório: aprovado, reprovado ou incompleto, a tabela dos passos com esperado, obtido, tempo e print, onde rodou, suas notas e os erros | Sim, depois de ler |
| `capturas/` | As imagens da tela, salvas por você ou pelo agente | Sim, se não mostrarem dados pessoais |
| `videos/` | As gravações da sessão, feitas por você ou pelo agente, com o passo a passo de cada uma | Sim, se não mostrarem dados pessoais |
| `logs.md` | Todas as linhas da sessão | Só para uso interno |
| `requisicoes/` | Cada requisição completa, com tokens e dados enviados | Só para uso interno |

O agente só anexa no Jira, no Octane ou em outro sistema quando você pede, e mostra antes o texto e os arquivos.

## Se der errado

| O que acontece | O que fazer |
| --- | --- |
| O agente responde sem usar o Copiloto | Abra uma conversa nova. Se continuar, comece o pedido com "usa o runner-copiloto para". |
| O Copiloto não aparece em **Agentes** como **Instalado** | Clique em **Instalar**. Se falhar, o cartão mostra o motivo. |
| O agente não lê o card | O seu Claude não tem acesso ao sistema. Cole o texto do card. |
| A validação saiu incompleta | Veja **Não verificado** na resposta: ele diz o que faltou, como um usuário de teste. |
| O agente não consegue tocar na tela | Ligue a chave **Agente pode tocar e digitar** na sessão ([Gerenciar sessões](../acompanhar/sessoes-e-aparelhos.md)). |
