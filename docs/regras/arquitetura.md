# Regra: arquitetura

Inviolável. Vale para qualquer código do Runner. As decisões por trás dela estão na [espinha](../arquitetura/espinha.md).

1. **DDD.** O código mora no contexto dono do assunto, em `src/contexts/<assunto>/`: `domain` decide e não faz IO; `application` orquestra e usa arquivos e ferramentas pelos utilitários de `shared`; `infrastructure` guarda os adaptadores do sistema. `src/entrypoints`, a interface e a CLI só ligam as partes: regra de negócio ali está no lugar errado.
2. **Nada duplicado.** Antes de qualquer correção ou função nova, procure no projeto inteiro quem já trata o assunto: pelo nome, pelo efeito e pelo código de erro. Se existe, estenda; se quase serve, ajuste na origem. Duas cópias da mesma lógica, controle, chave, texto ou canal já são duplicação: leve para o contexto dono e use nos dois lugares.
3. **Sem gambiarra.** Reproduza, ache a causa e corrija na origem, para todos os que passam por ali. Não vale aumentar um tempo de espera, esconder o erro, tratar um caso só nem deixar para depois.
4. **Feito para crescer.** Uma responsabilidade por arquivo, nomes do domínio, tipos em `*.types.ts` ou `.d.mts` e limites em `*.constants.*`. Caso novo entra pelo contrato ou por um adapter, sem mexer em quem já funciona. Não crie abstração sem uso agora.
5. **Correção com teste.** Toda correção leva o teste que falhava antes dela.

**Quem já trata.** Procure aqui antes de escrever de novo:

| Preciso de | Já existe em |
| --- | --- |
| Último nome de um caminho, no Mac, no Linux e no Windows | `src/shared/domain/values/text/path-name.mjs` |
| Tamanho em KB, MB ou GB | `src/shared/domain/values/size/bytes.mjs` |
| Achar um projeto, aparelho ou ambiente pelo que a pessoa escreveu | `src/shared/domain/values/choice/resolution.mjs` |
| Bloco de código, recuo e plural num relatório em Markdown | `src/contexts/observation/domain/report/markdown/markdown-blocks.mjs` |
| Ler JSON de um texto e separar a linha de uma requisição | `src/contexts/observation/domain/report/session/session-report.mjs` |
| Cobrir dado pessoal em arquivo que sai do computador | `src/contexts/observation/domain/logs/privacy/private-text.mjs` |
| Tirar segredo de uma linha de log | `src/shared/text/secrets/sanitize.mjs` |
| Pedir algo a outro processo e esperar a resposta | `src/shared/process/calls/pending-calls.mjs` |
| Ouvir ou anunciar um serviço na rede local (mDNS) | `src/contexts/devices/infrastructure/connection/network/` (`mdns-ears.mjs`, `mdns-announcer.mjs`) |
| Avisar quem acompanha uma mudança | `src/shared/domain/events/listeners.mjs` |
| Frase de uma instalação que mudou o que estava no aparelho | `src/contexts/installs/domain/install-notes.constants.mjs` |
| Saber se uma requisição falhou | `failedRequest`, em `src/contexts/observation/application/logs/log-query.mjs` |

**Exemplos.** O Espelhamento precisava continuar tentando quando o iPhone some por instantes. A marca `pending` das falhas já fazia isso para a sessão, então a correção foi marcar a falha, e não criar outra lista de erros. A permissão do agente aparece em Agentes e em cada sessão, no navegador, no Android e no iPhone, e a regra é uma só: `src/contexts/devices/domain/control/permission/control-switch.mjs`.

**Como conferir.** `tests/unit/project/structure/context-boundaries.test.mjs` recusa importação fora da ordem dos contextos e das camadas.
