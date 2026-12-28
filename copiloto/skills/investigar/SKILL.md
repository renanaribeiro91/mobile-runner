---
name: investigar
description: "Use quando há defeito, erro, tela branca, rede falhando ou comportamento estranho e a causa não é conhecida: investiga, por que deu erro, não funciona, travou, bug, why does it fail, root cause."
---
# Investigar
Leva um defeito até a causa, com prova antes e depois. Sem causa dita e provada, correção é palpite.
## Regra
```
NENHUMA CAUSA SEM REPRODUÇÃO E PROVA DO RUNNER
```
## Quando usar
- Use: defeito relatado, "funcionava e parou", falha intermitente.
- Não use: mudança já decidida (`corrigir-codigo`) ou fluxo sem defeito (`validar`).
## Passos
1. **Reproduzir** — `runner_status`, `sessions_list` (reaproveite sessão do mesmo projeto e plataforma) ou `session_run`; confira em `session_summary` se a branch, o commit e os projetos ligados (local ou publicado) são os do relato; siga o relato com `device_observe` e `device_flow` (um passo só: `device_act`). **Saída:** id da sessão e os passos que reproduzem.
2. **Registrar o antes** — `session_capture` e `session_summary` (erros do console e requisições com erro). **Saída:** caminho da captura e ids dos eventos.
3. **Isolar** — `session_logs` com `since` no último id antes do passo suspeito; `session_request` nas requisições com erro. **Saída:** a linha de log ou a requisição que diverge.
4. **Dizer a causa** — uma frase, achando o código por "Achar no código" do agente e lendo só o que a pista aponta: da tela para o componente, o serviço e o endereço chamado; estado interno pede `depurar`. **Saída:** causa e o que a derrubaria.
5. **Provar** — a observação que sustenta a causa; com plano ativo, anexe com `state.mjs provar`. **Saída:** prova gravada.
## Resposta
Nesta ordem, uma linha cada; o que não houver, diga que não há:
- **Causa:** uma frase que uma pessoa fora do código entende.
- **Tipo:** defeito, comportamento proposital (há regra ou teste que o pede) ou ainda não construído (não há código para isso), com a fonte ("Regra de negócio" do agente).
- **Onde no código:** arquivo:linha, ou por que não foi achado.
- **Como reproduzir:** os passos, numerados.
- **Prova:** sessão, captura e id do log ou da requisição.
- **Não verificado:** plataforma, ambiente ou caso que ficou de fora.
- **Próximo passo:** um só.
## Pare e pergunte quando
- O defeito não reproduz depois de tentar o relato por inteiro.
- A causa pede alterar dados ou apagar algo.
## Nunca / Sempre
- Nunca: chamar de defeito o que é proposital ou ainda não existe; corrigir antes de dizer a causa; contornar uma ferramenta do Runner que errou; repetir credenciais da pessoa em texto ou prova.
- Sempre: uma hipótese por vez; reproduzir na plataforma do relato; dizer o que não foi verificado.
## Liga com
`depurar` (estado interno), `corrigir-codigo` (mudança), `evidencias` (fechamento).
