# AGENTS.md — Mobile Runner

App desktop **Electron + React/TypeScript/Vite** sobre um motor **Node ESM** em `src/`, com CLI no mesmo core. Roda apps Angular, Ionic e Capacitor em workspaces isolados, por branch, stage e plataforma.

## Onde está cada assunto

Leia só o arquivo da tarefa. Uma fonte por assunto; o resto é link.

| Tarefa | Arquivo |
|---|---|
| Índice da documentação | [docs/README.md](docs/README.md) |
| Arquitetura e camadas | [docs/arquitetura/visao-geral.md](docs/arquitetura/visao-geral.md) |
| Decisões fechadas (AD-1 a AD-58) | [docs/arquitetura/espinha.md](docs/arquitetura/espinha.md) |
| Contrato do projeto: propriedades e erros | [docs/referencia/contrato-do-projeto.md](docs/referencia/contrato-do-projeto.md) (schema em `src/contracts/schemas/mobile-runner-project.schema.json`) |
| Contrato do projeto: por que e quem faz o quê | [docs/arquitetura/contrato-do-projeto.md](docs/arquitetura/contrato-do-projeto.md) |
| Sessões: plano, início, parar | [docs/arquitetura/fluxos.md](docs/arquitetura/fluxos.md) |
| Projetos ligados (`provides`, `requires`, `links`) | [docs/guias/projetos/projetos-ligados.md](docs/guias/projetos/projetos-ligados.md) |
| Android e iPhone: o que o Runner assume | [docs/guias/projetos/o-que-o-runner-faz.md](docs/guias/projetos/o-que-o-runner-faz.md) |
| Logs, rede, segredos e dados | [docs/referencia/dados-e-seguranca.md](docs/referencia/dados-e-seguranca.md) |
| Passo a passo do vídeo: resposta HTTP e objeto de analytics, o que é coberto e onde mudar | [docs/referencia/dados-e-seguranca.md](docs/referencia/dados-e-seguranca.md#passo-a-passo-do-vídeo-com-dado-pessoal-coberto) |
| IPC | [docs/referencia/ipc.md](docs/referencia/ipc.md) |
| CLI | [docs/referencia/cli.md](docs/referencia/cli.md) |
| MCP e agentes | [docs/guias/claude/claude.md](docs/guias/claude/claude.md) |
| MCP: ferramentas e canais | [docs/referencia/mcp.md](docs/referencia/mcp.md) |
| Tema e tokens da interface | [docs/referencia/tema-e-tokens.md](docs/referencia/tema-e-tokens.md) |
| Comportamento e telas | [docs/ux/EXPERIENCE.md](docs/ux/EXPERIENCE.md) |
| Testes e como validar | [docs/desenvolvimento.md](docs/desenvolvimento.md) |
| O que o produto faz e como conferir | [docs/operacao/status.md](docs/operacao/status.md) |
| Liberação e distribuição | [docs/operacao/criterios-de-liberacao.md](docs/operacao/criterios-de-liberacao.md) |

## Antes de editar

1. `git status --short --branch`: preserve alterações que não são suas.
2. Leia o código real. Em conflito com documentação, o código e a evidência vencem; corrija o documento.
3. Não reabra o que está em [espinha.md](docs/arquitetura/espinha.md) sem evidência nova.

## Regras invioláveis

Valem para toda mudança, inclusive correção urgente, sem exceção. Mudança que quebra uma delas não está pronta. Leia o arquivo do contexto **antes** de editar e **procure no projeto quem já trata o assunto antes de escrever qualquer correção**.

| Contexto | Leia quando a mudança tocar em | Em uma frase |
|---|---|---|
| [Arquitetura](docs/regras/arquitetura.md) | qualquer código | cada coisa no contexto dono, nada duplicado, sem gambiarra |
| [Causa e efeito](docs/regras/causa-e-efeito.md) | qualquer código, ferramenta ou versão | saiba o que a mudança afeta e confira esses pontos antes de entregar |
| [Desempenho](docs/regras/desempenho.md) | espera, processo, rede, tela, imagem, lista ou log | rápido e fluido é requisito: demora sem motivo é defeito, corrigido na hora |
| [Conexão com aparelhos](docs/regras/conexao-com-aparelhos.md) | Android, iPhone, navegador, Espelhamento, VPN ou Wi-Fi | funciona com ou sem VPN, por cabo ou Wi-Fi, e se recupera sozinho |

## Outras regras

- Checkouts dos apps cadastrados são somente leitura: use `git show <ref>:<path>`; nunca checkout, pull, install ou escrita neles.
- Sem commit, push, PR, deploy, reset ou clean sem pedido explícito do owner.
- Sem segredo em código, log, fixture, documentação ou UI; só nomes de chave. Exceção decidida pelo owner: o tráfego capturado do app em teste (Rede e console, na Web, no Android e no iPhone) é gravado completo, sem máscara, em `dataDir/sessions/<id>/requests/` (ver [dados-e-seguranca.md](docs/referencia/dados-e-seguranca.md)); os segredos do próprio Runner continuam redigidos. Outra exceção do owner: o valor de uma variável aparece na aba **Variáveis** quando a pessoa clica no olho dela (canal `secrets.reveal`, fora dos canais do agente) e em **Exportar .env**, que a pessoa pede; nunca em log, MCP ou agente.
- Sem `if` por id de projeto em domain, application ou UI: diferenças vão para o contrato do projeto (`.mobile-runner.json`) ou adapter.
- `spawn` sempre com `shell:false` e binário de `resolveBinary`; código de repositório roda com o Node resolvido, nunca `process.execPath`.
- Dados de execução só em `dataDir` (`MR_DATA_DIR` ou `~/.mobile-runner`).
- Ambientes são do projeto (`^[a-z][a-z0-9-]{0,30}$`, sem `web|android|ios|default`). Produção não existe como conceito: é um ambiente como qualquer outro, sem confirmação nem ordem especial. Capacitor: `cap copy`, nunca `cap sync`.
- Runner local: qualquer servidor Git é só fonte de código. Sem CI, webhook, worker remoto ou loja.
- Nenhuma entrega com teste falhando, `skip` novo, `.only` ou `TODO`.
- Rode só a verificação que a mudança alcança, conforme a tabela em [desenvolvimento.md](docs/desenvolvimento.md); o gate completo roda uma vez, depois da última edição.
- Prova vale por execução real: fixture, build isolado e documentação não aprovam fluxo. Não declare capacidade de um SO sem rodar nele.

## Comandos

`npm test` · `npm run typecheck` · `npm run build` · `npm run test:ui` · `npm run test:integration` · `npm run dev` · `npm run dist` · `node src/cli.mjs --help`

## Estado do produto

Capacidade nova ou limite novo: atualize a matriz de [docs/operacao/status.md](docs/operacao/status.md): cada célula é `real (data, evidência)`, `teste (arquivo)` ou `owner valida`. Sem SHAs nem histórico.
