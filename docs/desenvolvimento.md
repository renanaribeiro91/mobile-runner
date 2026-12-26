# Desenvolvimento do Runner

O motor está em `src/`, o processo Electron em `electron/` e a interface React em `ui/src/`. Leia a [arquitetura](arquitetura/visao-geral.md) antes de alterar contratos.

## Preparar

Na raiz do repositório:

```sh
npm ci
npm run dev
```

## Verificar alterações

Rode a verificação que a mudança alcança, não a suíte inteira a cada edição. Rodar demais custa tempo; rodar de menos deixa passar defeito.

| Você mudou | Rode |
| --- | --- |
| `ui/src/` | `npx biome check .`, `npm run typecheck`, `npm run test:ui`; toda tela em escuro, claro e janela pequena: `npm run screens -- <pasta> [cena]`, que aponta o que saiu cortado, espremido ou fora da janela (a liberação roda isso e página nova sem cena reprova), e olhe as fotos do que mudou; imagens da tela de sessão e custo dos logs: `npm run build && node tests/ui/capture/capture-sessao.mjs [shots\|perf\|lista\|tamanho]`; aba Agentes e processos iniciados: `node tests/ui/capture/capture-agentes.mjs` |
| `domain/` de um assunto | `npm test` |
| `application/` ou `infrastructure/` de um assunto, ou `src/shared/` | `npm test`, `npm run test:integration` |
| `electron/` (canais, preload, schemas) | `npm test`, `npm run test:integration`, `npm run test:ui` |
| `docs/guias/` | nenhuma suíte; confira que cada tópico da Ajuda continua apontando para um arquivo existente, porque a Ajuda lê esses `.md` no build |
| `tests/` | só a suíte do arquivo que você mexeu |
| `package.json`, `package-lock.json`, `.nvmrc`, `electron-builder.yml` | tudo, mais `npm run build` e `node scripts/verification/package/smoke-package.mjs` (empacota sem assinar, confere que `dist/`, `electron/` e `src/` do pacote são idênticos aos do repositório, abre o pacote em dados próprios, percorre as telas e mede a partida e a memória; não toca no app instalado). Roda no macOS, no Linux (sem tela: `dbus-run-session xvfb-run -a node ...`) e no Windows, onde não mede a memória |
| `.gitignore`, documentação fora de `docs/guias/`, arquivo que não entra no build | nenhuma |

Durante o trabalho, teste focado: `node scripts/development/run-tests.mjs tests/unit/<arquivo>`. Rodar o arquivo direto com `node --test` exige `MR_DATA_DIR` apontando para uma pasta temporária: sem ela o teste falha ao carregar, porque nenhum teste escreve na pasta de dados da pessoa (`~/.mobile-runner`). O gate completo roda uma vez, depois da última edição.

Os testes de tela rodam no macOS e no Linux; o que só existe com iPhone é pulado fora do Mac, com o motivo. No Linux sem tela, eles precisam de um gerenciador de janelas e do cofre de senhas do sistema (`xvfb`, `openbox` e `gnome-keyring`), porque o Runner usa os dois como num computador comum:

```sh
dbus-run-session xvfb-run -a -s "-screen 0 1600x1000x24" bash -c 'openbox & echo x | gnome-keyring-daemon --unlock --components=secrets; XDG_CURRENT_DESKTOP=GNOME npx playwright test tests/ui'
```

Três casos em que a tabela engana — nesses, rode a linha mais ampla:

- Mexer em IPC (canal, `preload`, schema) alcança a interface mesmo sem tocar em `ui/`.
- Mexer em `src/contexts/projects/domain/run/project-run.mjs`, no cálculo do digest do plano ou no contrato do projeto alcança a integração, porque plano e sessão recalculam a partir deles.
- Mexer em algo que a interface importa de fora de `ui/`, como texto de erro ou rótulo de plataforma, alcança `npm run test:ui`.

Quando a mudança afeta execução, valide também o fluxo real de sessão na plataforma alvo: teste isolado e build não substituem prova em aparelho ou sistema operacional. Para avaliar o próprio produto, consulte o [estado do produto](operacao/status.md).

## Onde mudar

| Mudança | Local |
| --- | --- |
| Regra de negócio | `src/contexts/<assunto>/domain/` |
| Coordenação de um caso de uso | `src/contexts/<assunto>/application/` |
| Arquivos, processos e ferramentas | `src/contexts/<assunto>/infrastructure/` |
| O que mais de um assunto usa | `src/shared/` |
| Escolher o assunto | [Assuntos](arquitetura/visao-geral.md#assuntos) |
| Entrada da CLI | `src/cli.mjs` |
| Resposta a uma chamada do app ou do agente | `src/entrypoints/core/commands/`, num arquivo `<assunto>.commands.mjs` |
| O que o motor mantém vivo entre as chamadas | `src/entrypoints/core/` |
| Allowlist e validação IPC | `electron/ipc/channels/ipc-channels.mjs` e `electron/ipc/validation/ipc-schemas.mjs` |
| Componente de interface | `ui/src/` |
| Contratos de repositório e do projeto | [Manifestos](referencia/manifestos.md) |

### Organização dos arquivos

- Cada arquivo mora na pasta do seu assunto. Uma pasta tem arquivos **ou** subpastas, nunca os dois. As exceções são endereços que outros programas usam: `scripts/install.sh`, `src/cli.mjs`, `src/mcp.mjs`, a entrada da interface em `ui/src/` e os comandos do plugin em `copiloto/scripts/`.
- Uma pasta guarda no máximo 6 assuntos. Passou disso, divida em subpastas com o nome do assunto (`detail/`, `request/`, `export/`), nunca com nome genérico (`utils/`, `misc/`).
- Valor fixo fica em `<arquivo>.constants.*`, ao lado de quem usa. Tipo da interface fica em `<arquivo>.types.ts`; o do motor, em JSDoc ou `.d.mts`.
- Na interface, o caminho é tela, assunto e tipo de arquivo: `ui/src/features/sessions/logs/detail/flyout/components/LogFlyout.tsx`. Dentro do assunto só existem `components/`, `hooks/`, `model/`, `types/`, `constants/` e `styles/`. O que duas telas usam fica em `ui/src/shared/<assunto>/`, com as mesmas pastas.
- Na interface, cada arquivo de `components/` e `hooks/` tem uma peça só, com o nome do arquivo, e no máximo 4 `useState`. Passou disso, o estado vira um hook do assunto ou uma peça filha. Cálculo sem tela fica em `model/`.
- No motor, um arquivo trata de um assunto e pode ter mais de uma função dele. O que o arquivo monta fica nele; a regra que ele usa e que faz sentido sozinha sai para um arquivo próprio.
- Regra ou frase que dois lugares usam tem uma casa só: a regra no `domain/` do assunto dono, a frase num `*.constants` ou em `src/shared/domain/errors/error-messages.mjs`. Dois limites com o mesmo número e motivos diferentes continuam separados.
- `tests/unit/` repete as pastas do código. `scripts/` separa desenvolvimento, build, liberação, verificação, medição e vídeos.

`tests/unit/project/structure/code-organization.test.mjs` reprova o que sair disso.

Para acrescentar um canal IPC, atualize allowlist, validação, tratamento no core e uso na interface. Preserve os dados do usuário e os checkouts cadastrados. Não fixe nomes de ambiente ou variantes no código.

O [guia de distribuição](operacao/distribuicao.md) descreve o empacotamento. As decisões de arquitetura estão na [espinha](arquitetura/espinha.md).
