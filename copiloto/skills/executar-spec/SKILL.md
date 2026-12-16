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
- Não use: defeito sem spec (`investigar`) ou fluxo avulso (`validar-fluxo`).
## Passos
1. **Ler** — a spec inteira, sem reescrevê-la. **Saída:** lista do que ela exige.
2. **Registrar** — critérios que um print, log, requisição ou ação do store prova: `state.mjs registrar --plano "<nome>" --criterio "<texto>"`. **Saída:** plano ativo com ids c1, c2...
3. **Executar** — mudança de código por `corrigir-codigo`; conferência por `validar-fluxo`; rode com `session_run`, `device_observe`, `device_act`, `device_wait`. **Saída:** sessão e passos feitos.
4. **Provar** — por critério: `state.mjs provar <id> --sessao <id> --tipo captura|log|requisição|store --id <id>` (`session_capture`, `session_logs`, `session_request`, `inspector_store` dão os ids). O script confirma no Runner antes de gravar. **Saída:** critério com prova.
5. **Fechar** — `state.mjs status`; o que falta é dito como não verificado; com tudo provado, `evidencias` e `state.mjs encerrar`. **Saída:** plano encerrado e relato.
## Pare e pergunte quando
- O critério é vago: proponha a versão verificável e pergunte.
- O Runner está fechado (o script de prova não grava).
## Nunca / Sempre
- Nunca: trocar o critério para caber na prova; alterar spec ou plano da pessoa; guardar corpo, token ou valor na prova.
- Sempre: registrar antes de executar; uma prova por critério; `encerrar` quando a pessoa pedir para parar.
## Liga com
`corrigir-codigo`, `validar-fluxo`, `evidencias`.
