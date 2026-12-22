---
name: depurar
description: "Use quando é preciso olhar dentro do app rodando: breakpoint, pausa, Elementos e CSS, Armazenamento, Store, rede ou desempenho: depura, pausa aqui, olha o store, o que tem no localStorage, inspeciona, debug."
---
# Depurar
Observa o estado real do app, sem alterá-lo, até a causa aparecer.
## Regra
```
OBSERVE O ESTADO REAL ANTES DE TEORIZAR E NÃO O ALTERE
```
## Quando usar
- Use: a causa depende de estado interno que tela e log não mostram.
- Não use: defeito ainda sem reprodução (`investigar`).
## Passos
1. **Posicionar** — `sessions_list`, `device_observe`; leve o app à tela do problema com `device_act`. **Saída:** sessão na tela certa.
2. **Escolher a janela** — `inspector_dom` (Elementos e CSS), `inspector_storage` (Armazenamento), `inspector_store` (ações e estados; `state` e `previous` mostram o que mudou), `inspector_sources` (breakpoint, pilha, variáveis), `inspector_performance`, `session_logs` e `session_request` (rede). **Saída:** o que cada janela mostrou.
3. **Retomar** — tire o app da pausa antes de seguir. **Saída:** app rodando.
4. **Anotar o achado** — ação do store, chave, id de requisição ou linha da pilha (o código vem de "Achar no código" do agente); com plano ativo, `state.mjs provar`. **Saída:** achado com id.
## Resposta
- **Achado:** o que o app tem agora, em uma frase.
- **Onde:** chave, ação do Store, elemento, requisição ou arquivo:linha.
- **Prova:** sessão e id. Valor sensível é citado pela chave.
- **Não verificado:** o que as janelas não mostraram.
## Pare e pergunte quando
- O inspetor não lê a página (`INSPECTOR_UNAVAILABLE`): diga e use as outras janelas.
- Observar exigiria alterar dados.
## Nunca / Sempre
- Nunca: mudar Store, armazenamento ou DOM para "ver se muda"; citar valor sensível em vez de chave e id; deixar o app pausado.
- Sempre: dizer por que pausou; ler antes de concluir; separar o lido do suposto.
## Liga com
`investigar` (de onde veio), `corrigir-codigo` (para onde vai).
