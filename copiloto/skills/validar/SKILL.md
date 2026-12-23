---
name: validar
description: "Use para percorrer um fluxo ponta a ponta no app (login, compra, cadastro) e conferir cada resultado: valida o fluxo, testa o fluxo, smoke test, QA, regressão, valida o card, valida o ticket, valida este md, roteiro de teste, passa por todas as telas, validate the flow, end to end."
---
# Validar
Executa cada passo do fluxo no app rodando e confere o resultado na tela, no log e na rede, em web, Android e iPhone com as mesmas regras.
## Regra
```
PASSO SÓ CONTA SE FOI EXECUTADO E CONFERIDO NESTA SESSÃO
```
## Quando usar
- Use: fluxo novo ou alterado, smoke test, regressão, mais de uma plataforma.
- Não use: falha já encontrada (`investigar`) ou spec com critérios (`executar-spec`).
## Passos
1. **Mapear** — com card, caso de teste ou `.md`, leia-o por "Card e roteiro" do agente e use os passos dele; passos e resultado esperado de cada um, incluindo voltar, repetir, duplo toque e parar no meio. Caminho da tela não dito: "Achar no código" do agente dá a rota. **Saída:** tabela passo e esperado.
2. **Preparar** — `runner_status`, `projects_list`, `sessions_list`; reaproveite sessão do mesmo projeto, ambiente e plataforma, senão `session_run`. **Saída:** id da sessão.
3. **Executar** — `device_observe` uma vez na tela nova; os passos até a próxima conferência vão num `device_flow`, com `expect` igual ao resultado esperado. Espera com dois finais possíveis: `wait` com `any` (sucesso ou mensagem de erro). **Saída:** passo feito.
4. **Conferir** — tela pelo que o lote devolveu; erros com `session_logs` e `session_summary`; rede com `session_request`. **Saída:** obtido por passo.
5. **Provar** — `session_capture` onde o resultado se decide; com plano ativo, `state.mjs provar`. **Saída:** captura e ids.
## Resposta
- **Resultado:** aprovado, reprovado ou incompleto, com a conta ("4 de 5 passos").
- Tabela Passo, Esperado, Obtido, Prova; o passo que falhou diz o que apareceu no lugar.
- **Não verificado:** o que ficou de fora e por quê. Incompleto nunca vira aprovado.
## Pare e pergunte quando
- O fluxo exige dado real da pessoa que ela não passou.
- O passo cria ou altera dados fora do que o fluxo pede.
## Nunca / Sempre
- Nunca: seguir depois de um passo que falhou; fazer o clique por fora do Runner; repetir credenciais da pessoa.
- Sempre: conhecer a tela antes de agir; testar a plataforma pedida; relatar passo, esperado, obtido e prova.
## Liga com
`investigar` (quando um passo falha), `executar-spec`, `evidencias`.
