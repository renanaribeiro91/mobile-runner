---
name: evidencias
description: "Use para fechar o trabalho com o pacote de evidências para ticket ou revisão: monta as evidências, anexa no Jira, pacote para o ticket, resumo da sessão, evidence package."
---
# Evidências
Monta o pacote final só com o que o Runner provou e diz o que não foi verificado.
## Regra
```
O PACOTE MOSTRA SÓ O PROVADO E DIZ O QUE NÃO FOI
```
## Quando usar
- Use: fim de validação, correção ou spec.
- Não use: trabalho ainda sem provas (`validar` ou `executar-spec`).
## Passos
O comando `state.mjs` é o de "Comandos: estado = …" no contexto da sessão; sem ele, `node ~/.mobile-runner/copiloto/scripts/state.mjs` (a cópia que o Runner instala na pasta de dados dele).
1. **Conferir** — com plano ativo, `state.mjs status`; critério sem prova entra como não verificado. **Saída:** lista provado e não verificado.
2. **Completar** — `session_capture` onde falta; vídeo com `session_record_start` e `session_record_stop` (navegador, Android e Simulator). **Saída:** caminhos das capturas e vídeos.
3. **Montar** — `session_evidence` com `session`, `title` e `notes` (passos e o não verificado). **Saída:** pasta com resumo.md, logs sem segredos, capturas e vídeos.
4. **Rever** — o resumo bate com as provas; sem dado pessoal nas notas. **Saída:** pasta conferida.
5. **Encerrar** — `state.mjs encerrar`; informe o caminho da pasta. **Saída:** plano encerrado.
## Pare e pergunte quando
- Anexar em Jira ou outro sistema: só se a pessoa pedir.
## Nunca / Sempre
- Nunca: afirmar sem prova nas notas; editar capturas ou logs.
- Sempre: escrever "não verificado" no que falta; manter o pacote na pasta do Runner.
## Liga com
`executar-spec`, `validar`.
