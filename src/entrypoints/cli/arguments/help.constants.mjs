// @ts-check
export const CLI_HELP = `Mobile Runner — execute apps Angular/Ionic/Capacitor em workspaces isolados.

Uso: mobile-runner <comando> [opções] [--json]

Ambiente
  doctor                         Verifica Node, Git, Android, Xcode, rede e download das dependências (npm)
  doctor --install node@X --yes  Instala um runtime Node no dataDir

Projetos
  repos list                     Lista os projetos cadastrados
  repos add --path <dir>         Cadastra um checkout (somente leitura)
  repos remove --repo <id>       Remove o cadastro
  repos working-copy --repo <id> Cria a cópia editável usada no Live Reload
  repos contract --repo <id> [--source branch|local] [--ref <branch>]
                                 Mostra o .mobile-runner.json da versão, os scripts do package.json e o que cada ambiente configura
  projects inspect --path <dir>  Mostra o que foi detectado, sem executar nada
  projects draft --path <dir>    Gera um rascunho do .mobile-runner.json para você revisar e commitar
  branches --host <id>           Lista branches locais e de origin em cache

Sessões
  session plan  --repo <id> --stage <s> [--source branch|local] [--ref <branch|tag|sha>] [--platform web|android|ios] [--variant <v>] [--device <id>] [--android-user work|personal|<id>] [--link <projeto>[@<ref>]]...
                 --android-user: perfil Android que recebe o app (padrão: trabalho, se o aparelho tiver)
                 --link: id de outro projeto cadastrado que oferece um item de requires deste app, na pasta dele (<projeto>) ou numa branch ou tag (<projeto>@<ref>); reaproveita a sessão dessa versão ou inicia junto; repita para cada item
  session start <mesmas opções> --plan-digest <sha> [--share]
  session list                   Lista as sessões
  session stop --session <id>    Para a sessão e limpa o workspace

Configuração
  config export [--path <arquivo>]           Exporta projetos e ambientes, sem segredos nem caminhos
  config import --path <arquivo>             Mostra o que mudaria
  config import --path <arquivo> --yes [--checkout <id>=<dir>]
                                 Aplica mantendo os valores locais; --checkout cadastra projeto novo

Claude
  mcp                            Servidor MCP (stdio) para o Claude operar o Runner; exige o app aberto

Manutenção
  logs --session <id> [--channel] [--severity] [--limit] [--follow]
  cache prune [--groups a,b] [--max-age-days N] [--dry-run]
                                 Libera o que pode ser refeito; recibos, capturas e logs ficam. Grupos: dependencies, installerCaches, gitCache,
                                 nodeRuntimes, androidSdk, androidEmulator, jdks, iosTools, sessionRecords, evidence, workingCopies.
                                 Cópias de sessões paradas, apps antigos, restos de atualização, cópias do Live Reload de projetos removidos
                                 e pastas temporárias esquecidas o Runner limpa sozinho
                                 (sessions, artifacts e oldVersions ainda são aceitos; padrão: sessions).
                                 --dry-run só mede, por grupo, o que sairia

Dados em MR_DATA_DIR (padrão: ~/.mobile-runner). Guia: docs/README.md
`;
