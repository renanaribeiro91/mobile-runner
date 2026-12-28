---
name: corrigir-codigo
description: "Use quando a pessoa pede para corrigir ou implementar no código do app e a mudança precisa de prova no app rodando: corrige, conserta, implementa, ajusta o código, fix, implement, patch."
---
# Corrigir código
Muda o código do app com prova do Runner antes e depois, no mesmo caminho. É a única skill que altera o app.
## Regra
```
NENHUMA MUDANÇA SEM O ANTES E O DEPOIS PROVADOS NO MESMO CAMINHO
```
## Quando usar
- Use: causa já dita ou mudança pedida com critério verificável.
- Não use: causa desconhecida (`investigar`).
## Passos
1. **Antes** — reproduza no Runner (`session_run` ou sessão aberta); `session_capture` e ids de log ou requisição. **Saída:** prova do estado atual.
2. **Entender** — diga a regra que a mudança cumpre e de onde ela vem ("Regra de negócio" do agente); sem fonte, pergunte antes de mudar. Ache o código por "Achar no código" do agente, leia o código ao redor e siga o estilo do projeto. **Saída:** a regra com a fonte e os arquivos que a causa exige.
3. **Mudar** — o mínimo que resolve, onde a regra já mora no código, sem refatorar o vizinho; confira quem mais usa o que mudou; nada do Copiloto entra na pasta do app. **Saída:** arquivos alterados.
4. **Depois** — `session_rerun` ou Live Reload (`session_logs`, busca "carregou"); repita o caminho do antes e capture. **Saída:** prova depois.
5. **Provar e testar** — com plano ativo, `state.mjs provar`; rode os testes do projeto que a mudança alcança. **Saída:** prova gravada e resultado dos testes.
## Resposta
- **Regra:** o que o app deve fazer, em uma frase, e a fonte.
- **Mudança:** arquivo:linha e o que mudou, em uma frase por arquivo.
- **Antes:** o defeito, com captura e id.
- **Depois:** o mesmo caminho, com captura e id novos.
- **Testes:** quais rodaram e o resultado; se nenhum rodou, diga.
- **Não verificado:** plataforma ou caso que ficou de fora.
## Pare e pergunte quando
- A regra não está escrita em lugar nenhum, ou as fontes se contradizem.
- A causa está no Runner e não no app: relate o defeito do Runner.
- A mudança sai do pedido.
## Nunca / Sempre
- Nunca: commit, push ou remoção recursiva sem pedido; escrever segredo em código, log ou prova; dar como corrigido só porque compilou.
- Sempre: antes e depois no mesmo caminho; mudar o mínimo; dizer o que não foi verificado.
## Liga com
`investigar`, `depurar`, `executar-spec`, `evidencias`.
