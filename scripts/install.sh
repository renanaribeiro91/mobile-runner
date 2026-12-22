#!/usr/bin/env bash
# Instala o Mobile Runner a partir deste checkout: compila o app nesta máquina e o coloca na pasta Aplicativos.
# Pode ser executado de novo a qualquer momento (reinstala a versão do checkout).
#
# Variáveis opcionais:
#   MR_DATA_DIR      pasta de dados do app (padrão: ~/.mobile-runner)
#   MR_APPS_DIR      pasta onde o app é instalado (padrão: /Applications; sem permissão nela, ~/Applications)
#   MR_NPM_REGISTRY  outro registro npm para baixar as dependências (padrão: o do package-lock.json)
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${MR_DATA_DIR:-$HOME/.mobile-runner}"
# A pasta Aplicativos do Mac; sem permissão de escrita nela (usuário padrão), a do próprio usuário.
if [ -n "${MR_APPS_DIR:-}" ]; then APPS_DIR="$MR_APPS_DIR"
elif [ -w /Applications ]; then APPS_DIR=/Applications
else APPS_DIR="$HOME/Applications"; fi
APP_NAME="Mobile Runner.app"
STARTED=$SECONDS

step() { printf '\n==> %s\n' "$1"; }
fail() {
  printf '\nERRO: %s\n' "$1" >&2
  if [ -n "${2:-}" ]; then printf 'Como resolver: %s\n' "$2" >&2; fi
  exit 1
}

step "Verificando pré-requisitos"
[ "$(uname -s)" = "Darwin" ] || fail "Este instalador é para macOS." "Use um Mac (Apple Silicon ou Intel)."
xcode-select -p >/dev/null 2>&1 || fail "Ferramentas de Linha de Comando do Xcode não instaladas." \
  "rode 'xcode-select --install' e repita. Ajuda: https://developer.apple.com/xcode/resources/"
command -v git >/dev/null 2>&1 || fail "Git não encontrado." "rode 'xcode-select --install'. Ajuda: https://git-scm.com/download/mac"
command -v node >/dev/null 2>&1 || fail "Node.js não encontrado." "instale o Node.js LTS: https://nodejs.org/pt/download"
command -v npm >/dev/null 2>&1 || fail "npm não encontrado." "reinstale o Node.js LTS: https://nodejs.org/pt/download"
git -C "$SRC" rev-parse --git-dir >/dev/null 2>&1 || fail "Esta pasta não é um clone Git do Mobile Runner." "clone o repositório com 'git clone <url>' e rode o script de dentro dele."

cd "$SRC"
if [ -f .nvmrc ]; then REQUIRED="$(tr -dc '0-9.' < .nvmrc | cut -d. -f1)"
else REQUIRED="$(node -p "(/\d+/.exec(require('./package.json').engines?.node ?? '') ?? ['0'])[0]")"; fi
CURRENT="$(node -p 'process.versions.node.split(".")[0]')"
[ "$CURRENT" -ge "$REQUIRED" ] || fail "Node.js $CURRENT encontrado; é preciso a versão $REQUIRED ou mais nova." "instale o Node.js LTS: https://nodejs.org/pt/download"
NODE_BIN="$(dirname "$(command -v node)")"
VERSION="$(node -p "require('./package.json').version")"
printf 'Node %s, Git %s, Xcode CLT ok. Versão a instalar: %s\n' "$(node -v)" "$(git --version | cut -d' ' -f3)" "$VERSION"

step "Instalando dependências (npm ci)"
REGISTRY=()
if [ -n "${MR_NPM_REGISTRY:-}" ]; then
  # O lockfile guarda o endereço de cada pacote; usa uma cópia reapontada e devolve o original no fim.
  LOCK_BACKUP="$(mktemp)"
  cp package-lock.json "$LOCK_BACKUP"
  trap 'cp "$LOCK_BACKUP" package-lock.json; rm -f "$LOCK_BACKUP"' EXIT
  node --input-type=module -e 'const [, module, registry] = process.argv; await (await import(module)).retargetLockfile("package-lock.json", registry);' \
    "$SRC/src/contexts/updates/application/updates.mjs" "$MR_NPM_REGISTRY"
  REGISTRY=(--registry "$MR_NPM_REGISTRY")
  printf 'Usando o servidor de pacotes %s\n' "$MR_NPM_REGISTRY"
fi
npm ci --no-audit --no-fund ${REGISTRY[@]+"${REGISTRY[@]}"} || fail "Não foi possível instalar as dependências." \
  "confira a internet (e a VPN ou o login no registro npm, se a sua rede exige) e rode de novo. Se a sua rede exige um espelho npm próprio: MR_NPM_REGISTRY=<endereço do espelho> $0"

step "Compilando o app"
# `uname -m` responde x86_64 quando o terminal roda sob Rosetta; este sysctl responde pela máquina real.
ARCH="$([ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = "1" ] && echo arm64 || echo x64)"
rm -rf release
npm run build || fail "A compilação da interface falhou." "veja as mensagens acima; se o checkout tem alterações locais, rode 'git status'."
# Sem Developer ID, sem publicar nada: o build sai com assinatura temporária e logo abaixo recebe a identidade própria deste Mac.
CSC_IDENTITY_AUTO_DISCOVERY=false node node_modules/electron-builder/cli.js --dir --mac "--$ARCH" --publish never -c.mac.identity=- \
  || fail "O empacotamento do app falhou." "veja as mensagens acima e rode de novo."
BUILT="$(find release -maxdepth 2 -type d -name '*.app' | head -n 1)"
[ -n "$BUILT" ] || fail "O app compilado não foi encontrado em release/." "rode de novo; se persistir, apague a pasta release/."

step "Assinando o app"
# Uma identidade só deste Mac, criada na primeira vez no chaveiro de login: o macOS reconhece o app a cada atualização e mantém as permissões já dadas.
node --input-type=module -e 'const [, module, app] = process.argv; const result = await (await import(module)).signApp(app); console.log(result.identity === "local" ? "App assinado com a identidade local do Mobile Runner." : `AVISO: ${result.reason}. O app segue com a assinatura temporária e o macOS pode pedir de novo as permissões (Gravação de Tela, Rede Local) a cada atualização.`);' \
  "$SRC/src/contexts/updates/infrastructure/code-signing.mjs" "$BUILT"

step "Instalando em $APPS_DIR"
mkdir -p "$APPS_DIR"
mkdir -p -m 700 "$DATA_DIR"
TARGET="$APPS_DIR/$APP_NAME"
STAGED="$APPS_DIR/.$APP_NAME.incoming"
rm -rf "$STAGED"
ditto "$BUILT" "$STAGED"
if [ -d "$TARGET" ]; then
  rm -rf "$TARGET.replaced"
  mv "$TARGET" "$TARGET.replaced"
fi
mv "$STAGED" "$TARGET"
rm -rf "$TARGET.replaced"

# Instalação anterior em outra pasta: sai, para não ficarem dois Mobile Runner no Launchpad e na busca.
OLD_APP="$(node -e 'try { process.stdout.write(require(process.argv[1]).appPath || "") } catch {}' "$DATA_DIR/install.json")"
if [ -n "$OLD_APP" ] && [ "$OLD_APP" != "$TARGET" ] && [ "$(basename "$OLD_APP")" = "$APP_NAME" ] && [ -d "$OLD_APP" ]; then
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u "$OLD_APP" 2>/dev/null || true
  rm -rf "$OLD_APP" && printf 'Removida a instalação anterior em %s\n' "$OLD_APP"
fi

# Só install.json é escrito no dataDir: configurações, projetos, catálogo e segredos não são tocados.
node -e '
const fs = require("fs"), path = require("path");
const [dataDir, sourceDir, version, appPath, nodeBin] = process.argv.slice(1);
const file = path.join(dataDir, "install.json");
let remoteUrl = "";
try { remoteUrl = require("child_process").execFileSync("git", ["-C", sourceDir, "remote", "get-url", "origin"], { encoding: "utf8" }).trim(); } catch {}
try { const url = new URL(remoteUrl); url.username = ""; url.password = ""; remoteUrl = url.href; } catch {}
const install = { sourceDir, remoteUrl, channel: "stable", installedVersion: version, installedAt: new Date().toISOString(), appPath, nodeBin };
fs.writeFileSync(file + ".tmp", JSON.stringify(install, null, 2) + "\n", { mode: 0o600 });
fs.renameSync(file + ".tmp", file);
' "$DATA_DIR" "$SRC" "$VERSION" "$TARGET" "$NODE_BIN"

# O app compilado não fica na pasta do projeto: cópia solta aparece na busca e no Launchpad como se fosse outro Mobile Runner.
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u "$BUILT" 2>/dev/null || true
rm -rf release

printf '\nPronto: Mobile Runner %s instalado em %s (%ss).\n' "$VERSION" "$TARGET" "$((SECONDS - STARTED))"
printf 'Abra pela pasta Aplicativos, pelo Launchpad ou com: open "%s"\n' "$TARGET"
open "$TARGET" 2>/dev/null || true
