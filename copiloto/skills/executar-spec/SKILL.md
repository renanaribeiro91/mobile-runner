---
name: executar-spec
description: "Use quando a pessoa passa spec, plano, história ou critérios de aceite para cumprir: executa a spec, cumpre estes critérios, spec-driven, implementa e valida, execute this spec, acceptance criteria."
---
# Executar spec
Transforma a spec em critérios verificáveis e só os dá por cumpridos com prova gravada. O plano fica fora do app e sobrevive a pausa e compactação.
## Regra
```
CADA CRITÉRIO TEM PROVA GRAVADA, OU É DITO NÃO VERIFICADO
```
## Quando usar
- Use: spec, plano, história, lista de critérios; retomar trabalho longo (comece por `state.mjs status`).
- Não use: defeito sem spec (`investigar`) ou fluxo avulso (`validar`).
## Passos
1. **Ler** — a spec inteira, uma vez, sem reescrevê-la; o que ela deixa em aberto segue "Regra de negócio" do agente. **Saída:** lista do que ela exige.
2. **Registrar** — critérios que um print, log, requisição ou ação do store prova, todos em um único comando, repetindo `--criterio`: `state.mjs registrar --plano "<nome>" --criterio "<texto>" --criterio "<texto>"`. **Saída:** plano ativo com ids c1, c2...
3. **Executar** — mudança de código por `corrigir-codigo`; conferência por `validar`; rode com `session_run`, `device_observe`, `device_flow` com `check` igual ao texto curto do critério (o resultado e o print entram sozinhos no relatório), `device_act`. **Saída:** sessão e passos feitos.
4. **Provar** — por critério: `state.mjs provar <id> --sessao <id> --tipo captura|log|requisição|store --id <id>` (`session_logs` dá o id do log e da requisição, `session_capture` o caminho do arquivo, `inspector_store` o número da ação). O script confirma no Runner antes de gravar. **Saída:** critério com prova.
5. **Fechar** — `state.mjs status`; o que falta é dito como não verificado; sempre `session_evidence`, com `notVerified` para cada critério sem prova; com tudo provado, `state.mjs encerrar`. **Saída:** relatório e plano encerrado.
## Resposta
- **Resultado:** quantos critérios têm prova ("2 de 3 critérios").
- Tabela Critério, Situação (cumprido, não cumprido, não verificado), Prova.
- **Não verificado:** cada critério sem prova e o que falta para provar.
- **Relatório:** o caminho de `resumo.md`, pronto para enviar.
## Pare e pergunte quando
- O critério é vago: proponha a versão verificável e pergunte.
- O Runner não abre depois de `runner_status` e uma nova tentativa (o script de prova não grava).
## Nunca / Sempre
- Nunca: trocar o critério para caber na prova; alterar spec ou plano da pessoa; guardar corpo, token ou valor na prova.
- Sempre: registrar antes de executar; uma prova por critério; `encerrar` quando a pessoa pedir para parar.
## Liga com
`corrigir-codigo`, `validar`, `evidencias`.
