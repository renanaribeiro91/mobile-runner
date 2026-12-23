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
1. **Conferir** — com plano ativo, `state.mjs status`; critério sem prova entra como não verificado. **Saída:** lista provado e não verificado.
2. **Completar** — `session_capture` onde falta; vídeo com `session_record_start` e `session_record_stop` (navegador, Android, Simulator e iPhone físico, que grava pela janela do Runner). Para dois celulares num arquivo só, `phone_mirror` (`capture`, `record_start`, `record_stop`), que não tem passo a passo. O `session_record_stop` devolve também o passo a passo do vídeo (`steps`, um `.md` com toques, chamadas e erros por minuto): use-o como "como reproduzir" em vez de escrever de memória. **Saída:** caminhos das capturas, vídeos e passo a passo.
3. **Montar** — `session_evidence` com `session`, `title` e `notes` (passos e o não verificado). O arquivo sai no padrão do Runner: não escreva outro modelo. **Saída:** pasta com resumo.md, logs.md, capturas e vídeos.
4. **Rever** — leia o `resumo.md`: bate com as provas e não expõe token nem dado pessoal, nem nas linhas de erro do app. **Saída:** pasta conferida.
5. **Encerrar** — `state.mjs encerrar`; informe o caminho da pasta. **Saída:** plano encerrado.
## Resposta
- **Pasta:** o caminho completo e o que há nela.
- **Texto para o ticket:** pronto para colar, com o que foi testado, onde (projeto, branch, commit, ambiente, plataforma), resultado, como reproduzir se houve erro, e o que não foi verificado.
- **Antes de anexar:** `resumo.md`, `capturas/` e `videos/` (com o passo a passo de cada vídeo) são o anexo; o passo a passo mostra a resposta das chamadas que falharam, com senha, token, CPF e e-mail cobertos; mesmo assim, confira se ela não traz dado pessoal; `logs.md` e `requisicoes/` trazem o tráfego completo do app, com tokens e dados pessoais.
## Pare e pergunte quando
- Anexar em Jira, Octane ou outro sistema: só se a pessoa pedir; mostre antes o texto e os arquivos.
- `logs.md` ou `requisicoes/` iriam no anexo: diga o que eles contêm e espere o sim.
## Nunca / Sempre
- Nunca: afirmar sem prova nas notas; editar capturas ou logs.
- Sempre: escrever "não verificado" no que falta; manter o pacote na pasta do Runner.
## Liga com
`executar-spec`, `validar`.
