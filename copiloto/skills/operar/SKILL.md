---
name: operar
description: "Use quando a pessoa pede para executar algo no app, sem pedir conferência de fluxo: rodar, iniciar ou entrar numa sessão, abrir o app no emulador, simulador ou iPhone, ir até uma tela, tocar, digitar ou ler a tela: roda o app, rodar o app, inicia uma sessão, inicia uma nova sessão, entra na sessão, abre o app, vai na tela, navega até, toca em, vai de novo, open the app, run the app, start a session, tap."
---
# Operar
Faz no app o que a pessoa pediu, nas palavras dela, e confirma o resultado lendo a tela.
## Regra
```
O QUE JÁ SE SABE NÃO SE PERGUNTA; O RESULTADO SE CONFERE NA TELA
```
## Quando usar
- Use: o pedido é fazer ou ver algo no app: rodar, entrar na sessão, ir a uma tela, tocar, digitar, ler a tela.
- Mostrar, comparar ou gravar celulares de verdade, sem rodar projeto, é `phone_mirror`: não precisa de sessão e não toca na tela. Celular que não aparece: `phone_mirror` com `list` diz o que falta e o próximo passo da pessoa.
- Não use: conferir o resultado de um fluxo (`validar`), explicar defeito (`investigar`), cumprir spec (`executar-spec`).
## Passos
O Runner já instrui o método das ferramentas (`session_run` com `say`, `device_observe`, `device_flow`, `device_act`, `device_wait`); aqui só o que fica por conta de quem opera.
1. **Reaproveitar** — `sessions_list` antes de `session_run`: sessão em andamento do mesmo projeto, plataforma e aparelho é usada. **Saída:** id da sessão.
2. **Fazer** — para ir a uma tela, tente primeiro `device_flow` com `goTo`; se não houver caminho salvo, ache o lugar e, se a pessoa pedir ou for voltar lá, mande os passos com `saveAs`. Aviso do app que atrapalha sempre: ofereça guardar com `project_screens`, e só ligue com o sim da pessoa. Caminho conhecido vai inteiro num `device_flow`, com `expect` no passo que troca de tela; um passo só, `device_act` por `target` (`near` ou `inside` se houver iguais), nunca por coordenada quando o elemento tem nome. **Saída:** passo feito.
3. **Confirmar** — a resposta do passo já traz a tela final e o que mudou; `device_observe` só se faltar algo. **Saída:** o que a tela mostra.
## Resposta
Uma ou duas frases: em que tela o app está, em qual sessão e plataforma, e o que apareceu. Se não deu, o motivo e o que a pessoa pode fazer. Sem listar ferramentas nem passos internos.
## Pare e pergunte quando
- O Runner devolve uma pergunta com opções e não há como decidir sozinho; em fluxo agêntico, decida o que dá para decidir e siga.
- O passo apaga dados ou cria algo fora do pedido.
## Nunca / Sempre
- Nunca: perguntar o que a conversa ou o Runner já dizem; tocar por outro meio.
- Sempre: observar antes de agir; dizer o que a tela mostra depois; relatar o que não deu.
## Liga com
`validar` (fluxo completo), `investigar` (algo falhou), `evidencias`.
