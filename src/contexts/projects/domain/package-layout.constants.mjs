export const LAYOUT_PROBLEMS = [
  ['WORKSPACE_ROOT_APP_REVIEW_REQUIRED', 'o app é a raiz de um workspace; cadastre um app que seja membro dele, como apps/<nome>'],
  ['WORKSPACE_PATTERN_UNSUPPORTED', 'o workspace usa um padrão de pastas que o Runner não entende; use caminhos literais ou um "*" no fim, como "apps/*"'],
  ['NESTED_WORKSPACE_REVIEW_REQUIRED', 'há workspaces dentro de workspaces; deixe um único workspace, na raiz'],
  ['PACKAGE_MANAGER_CONFLICT', 'o lockfile não bate com o "packageManager" do package.json; mantenha só o lockfile do gerenciador declarado'],
  ['MULTIPLE_LOCKFILES', 'há mais de um lockfile; mantenha só o do gerenciador do projeto'],
  ['PACKAGE_MANAGER_UNKNOWN', 'o "packageManager" do package.json não é válido; use "npm@x", "yarn@x" ou "pnpm@x" com a versão'],
];
