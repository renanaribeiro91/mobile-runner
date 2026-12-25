# Referência da CLI

A CLI usa o core do aplicativo. Em desenvolvimento, na raiz do repositório, troque `mobile-runner` por `node src/cli.mjs`. A ajuda da versão instalada mostra todos os comandos e opções:

```sh
node src/cli.mjs --help
```

`--json` solicita saída estruturada. Não presuma o formato da mensagem sem essa opção.

## Comandos

| Comando | Função |
| --- | --- |
| `doctor` | Inspeciona a máquina: Node, Git, Android, Xcode, rede e registro npm. |
| `doctor --install node@X --yes` | Instala um runtime Node na pasta de dados. |
| `repos list` | Lista os projetos cadastrados. |
| `repos add --path <dir>` | Cadastra um checkout (somente leitura). |
| `repos remove --repo <id>` | Remove o cadastro. |
| `repos working-copy --repo <id>` | Cria a cópia editável usada no Live Reload. |
| `repos contract --repo <id> [--source branch\|local] [--ref <branch>]` | Mostra o `.mobile-runner.json` da versão, os scripts do `package.json`, o que cada ambiente, variante e plataforma configura e se a versão pode ser editada. |
| `projects inspect --path <dir>` | Mostra o que foi detectado, sem executar nada. |
| `projects draft --path <dir>` | Gera um rascunho do `.mobile-runner.json` para revisar e commitar; não grava no projeto. |
| `branches --host <id>` | Lista branches locais e de `origin` em cache. |
| `session plan --repo <id> --stage <ambiente>` | Verifica e devolve `planDigest`. |
| `session start --repo <id> --stage <ambiente> --plan-digest <digest>` | Inicia depois de nova verificação. |
| `session list` | Lista as sessões. |
| `session stop --session <id>` | Para a sessão e limpa a cópia de trabalho. |
| `config export [--path <arquivo>]` | Exporta projetos e ambientes, sem segredos nem caminhos. |
| `config import --path <arquivo>` | Mostra o que mudaria; com `--yes`, aplica mantendo os valores locais. `--checkout <id>=<dir>` cadastra um projeto novo. |
| `mcp` | Servidor MCP (stdio) para o Claude operar o Runner; exige o app aberto. |
| `logs --session <id> [--channel] [--severity] [--limit] [--follow]` | Consulta os logs de uma sessão. |
| `cache prune [--groups a,b] [--max-age-days N] [--dry-run]` | Libera o que pode ser refeito; recibos, capturas e logs ficam. Uso avançado, por grupo: `dependencies`, `installerCaches`, `gitCache`, `nodeRuntimes`, `androidSdk`, `jdks`, `iosTools`; `sessions` (padrão), `artifacts` e `oldVersions` também são aceitos, mas o Runner já os limpa sozinho (ao abrir, ao parar uma sessão e depois de atualizar). Com sessão em andamento, os grupos de pastas inteiras (`installerCaches` em diante) não saem. `--dry-run` só mede e devolve, por grupo, `bytes` e `freed`; o que o sistema negar volta em `failed` com o código. |

`session plan` e `session start` aceitam `--source branch|local`, `--ref <branch|tag|sha>`, `--platform web|android|ios`, `--variant`, `--device`, `--android-user work|personal|<id>`, `--link <projeto>[@<ref>]` (id de outro projeto cadastrado que o app usa; sem `@` é a pasta dele, com `@` uma branch ou tag; repita uma vez para cada item de `requires`). No início, use as mesmas opções do plano e informe `--plan-digest`. `--share` solicita compartilhamento.

## Exemplo

```sh
mobile-runner repos add --path /caminho/do/projeto --json
mobile-runner session plan --repo ID_DO_REPOSITORIO --stage dev --platform web --json
mobile-runner session start --repo ID_DO_REPOSITORIO --stage dev --platform web --plan-digest DIGEST_DO_PLANO --json
mobile-runner session list --json
mobile-runner session stop --session ID_DA_SESSAO --json
```

`dev` é um exemplo; use o ambiente declarado no projeto. O comando `session start` requer o digest devolvido pelo plano.

A variável `MR_DATA_DIR` determina a pasta de dados; sem ela, o padrão é `~/.mobile-runner`. Veja [Gerenciar sessões](../guias/acompanhar/sessoes-e-aparelhos.md) para o uso passo a passo na tela.

## Opções de sessão

`session plan` e `session start` aceitam as mesmas escolhas da janela **Nova sessão**. `session start` exige o `--plan-digest` que `session plan` devolve; sem ele, o início é recusado.

- `--repo <id>` e `--stage <ambiente>`: o projeto e o ambiente do arquivo.
- `--source branch|local` e `--ref <branch|tag|sha>`: de onde vem o código. `local` é o Live Reload; `branch` com `--ref` é a Branch.
- `--platform web|android|ios`: a plataforma. `ios` só aparece no Mac.
- `--variant <v>`: a variante, quando o projeto tem variantes.
- `--device <id>`: o aparelho. Sem ele, o Runner escolhe o primeiro conectado ou liga o primeiro emulador.
- `--android-user work|personal|<id>`: o perfil Android que recebe o app. Padrão: trabalho, se o aparelho tiver.
- `--link <projeto>[@<ref>]`: outro projeto cadastrado que oferece um item de `requires` deste app. Repita para cada item. Veja [Projetos ligados](../guias/projetos/projetos-ligados.md).
- `--share` (só em `session start`): compartilha a sessão web na rede local.

`logs --session <id>` aceita `--channel` e `--severity` para filtrar, `--limit` para o tamanho da página e `--follow` para acompanhar.
