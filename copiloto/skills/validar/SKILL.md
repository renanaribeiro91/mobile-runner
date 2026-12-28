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
1. **Mapear** — com card, caso de teste ou `.md`, leia-o por "Card e roteiro" do agente e use os passos dele; o esperado de cada passo vem de "Regra de negócio", nunca do que a tela mostrou; passos e resultado esperado de cada um, incluindo voltar, repetir, duplo toque e parar no meio. Caminho da tela não dito: "Achar no código" do agente dá a rota. Levante também o que o fluxo vai pedir no meio: login e massa, anexo, permissão, localização, biometria, código de confirmação, e o que ele grava. O Runner já resolve permissão, localização, biometria e anexo (`device_environment`); o resto que faltar, peça numa pergunta só. Diga à pessoa a lista de passos antes de rodar. **Saída:** nome e resultado esperado de cada passo, e nada faltando.
2. **Preparar** — `runner_status`, `projects_list`, `sessions_list`; reaproveite sessão do mesmo projeto, ambiente e plataforma, senão `session_run`. Confira o ambiente ("Imprevistos" do agente). **Saída:** id da sessão e o servidor em uso.
3. **Executar** — `device_observe` uma vez na tela nova; cada passo do mapa é um `device_flow` com `check` (o nome do passo) e `expect` igual ao resultado esperado; lugar já salvo vai por `goTo`, e o que será repetido (regressão, reteste, outra plataforma) é salvo com `saveAs`. Espera com dois finais: `wait` com `any`, o esperado primeiro e a mensagem de erro depois. Botão mais abaixo na página é achado pelo nome, sem rolar antes. Tela que pede anexo: `device_environment` `system` `add_file` com o arquivo da pessoa, sem tocar no botão de anexar; sem arquivo dela, pergunte se vale um de teste. O passo que envia, paga ou grava vai sozinho, depois de ler o resumo na tela, e espera o resultado (o protocolo, a confirmação). O Runner confere, tira o print e grava no relatório. Falhou sem causa clara: repita uma vez, sem reenviar o que grava; se o resultado mudar, relate os dois. **Saída:** passo aprovado ou reprovado.
4. **Conferir** — a resposta do lote já traz a tela, os erros e as chamadas que falharam: não chame `device_observe`, `session_logs`, `session_summary` nem `session_capture` para repetir isso. `session_request` só para a chamada que explica uma falha. **Saída:** causa do que falhou.
5. **Relatar** — sempre, também quando reprova: `session_evidence` com `title` (o que foi validado), `notes` (a causa da falha, se houve) e `notVerified` (os passos do mapa que ficaram de fora); com plano ativo, `state.mjs provar`. **Saída:** resultado e pasta do relatório.
## Resposta
- **Resultado:** o `result` do relatório: aprovado, reprovado ou incompleto, com a conta.
- Tabela Passo, Esperado, Obtido, Prova, igual à do relatório; o passo que falhou diz o que apareceu no lugar e por quê.
- **Relatório:** o caminho de `resumo.md`, pronto para enviar.
- **Não verificado:** o que ficou de fora e por quê. Incompleto nunca vira aprovado.
## Pare e pergunte quando
- O fluxo exige dado real da pessoa que ela não passou.
- O passo cria ou altera dados fora do que o fluxo pede.
## Nunca / Sempre
- Nunca: seguir depois de um passo que falhou; repetir o mesmo passo sem mudar nada; mandar uma senha recusada outra vez; fazer o clique por fora do Runner; repetir credenciais da pessoa.
- Sempre: conhecer a tela antes de agir; testar a plataforma pedida; relatar passo, esperado, obtido e prova.
## Liga com
`investigar` (quando um passo falha), `executar-spec`, `evidencias`.
