// @ts-check
import { freeze } from '../../../shared/domain/errors.mjs';

// Single source of install/docs links shown by doctor, plan errors, CLI and UI. Each entry is a PrerequisiteAction proposed/v1.
const reviewedAt = '2026-11-06', all = ['darwin', 'linux', 'win32'];
const entry = (code, title, detectorId, actionKind, urls, instructions, hostOS = all) =>
  ({ schemaVersion: 'proposed/v1', code, title, hostOS, detectorId, actionKind, ...urls, instructions, recheckUseCase: 'doctor.run', source: actionKind === 'organization-action' ? 'organization-approved' : 'official-curated', reviewedAt });

export const prerequisiteCatalog = freeze([
  entry('NODE_REQUIRED', 'Node.js', 'node', 'official-download', { installUrl: 'https://nodejs.org/en/download', configureUrl: 'https://docs.npmjs.com/downloading-and-installing-node-js-and-npm', runnerInstall: { id: 'node', hostOS: all } }, ['Instale a versão do Node que o projeto usa.']),
  entry('NPM_REQUIRED', 'npm', 'npm', 'official-setup', { configureUrl: 'https://docs.npmjs.com/downloading-and-installing-node-js-and-npm' }, ['O npm acompanha o Node.js; reinstale o Node se faltar.']),
  entry('GIT_REQUIRED', 'Git', 'git', 'official-download', { installUrl: 'https://git-scm.com/downloads', runnerInstall: { id: 'git', hostOS: ['darwin'] } }, ['No Mac o Runner abre o instalador oficial da Apple; nos outros sistemas use o link.']),
  entry('JDK_REQUIRED', 'Java (JDK 21)', 'jdk', 'official-download', { installUrl: 'https://adoptium.net/temurin/releases/?version=21', configureUrl: 'https://developer.android.com/build/jdks', runnerInstall: { id: 'jdk', hostOS: all } }, ['Use o botão Instalar: o Runner instala o Java.']),
  entry('ANDROID_SDK_REQUIRED', 'Android Studio e SDK', 'sdk', 'official-download', { installUrl: 'https://developer.android.com/studio', configureUrl: 'https://developer.android.com/tools/variables', runnerInstall: { id: 'android-sdk', hostOS: all } }, ['Use o botão Instalar: o Runner instala o Android SDK.']),
  entry('ANDROID_CMDLINE_TOOLS_REQUIRED', 'Ferramentas de linha de comando do Android', 'sdk-tools', 'official-setup', { configureUrl: 'https://developer.android.com/tools', runnerInstall: { id: 'android-cmdline-tools', hostOS: all } }, ['Use o botão Atualizar: o Runner adiciona as ferramentas de linha de comando ao seu Android SDK.']),
  entry('ADB_REQUIRED', 'Android SDK Platform-Tools (adb)', 'adb', 'official-download', { installUrl: 'https://developer.android.com/tools/releases/platform-tools', runnerInstall: { id: 'android-sdk', hostOS: all } }, ['Use o botão Instalar: o Runner instala o Android SDK com a ferramenta de aparelhos.']),
  entry('ANDROID_EMULATOR_REQUIRED', 'Android Emulator e AVD', 'emulator', 'official-setup', { configureUrl: 'https://developer.android.com/studio/run/managing-avds', runnerInstall: { id: 'android-emulator', hostOS: all } }, ['Use o botão Instalar: o Runner instala o emulador e cria o aparelho virtual.']),
  entry('EMULATOR_ACCELERATION_REQUIRED', 'Aceleração do emulador', 'acceleration', 'official-setup', { configureUrl: 'https://developer.android.com/studio/run/emulator-acceleration' }, ['Ative KVM (Linux) ou WHPX (Windows).'], ['linux', 'win32']),
  entry('XCODE_REQUIRED', 'Xcode', 'xcode', 'official-download', { installUrl: 'https://developer.apple.com/xcode/' }, ['Instale o Xcode completo pela App Store, abra-o uma vez e aceite os termos.'], ['darwin']),
  entry('COCOAPODS_REQUIRED', 'CocoaPods', 'cocoapods', 'official-setup', { configureUrl: 'https://guides.cocoapods.org/using/getting-started.html', runnerInstall: { id: 'cocoapods', hostOS: ['darwin'] } }, ['Use o botão Instalar: o Runner instala e confere o resultado.'], ['darwin']),
  entry('IOS_SIMULATOR_REQUIRED', 'Simulador do iPhone', 'simctl', 'official-setup', { configureUrl: 'https://developer.apple.com/documentation/xcode/installing-additional-simulator-runtimes', runnerInstall: { id: 'ios-simulator-runtime', hostOS: ['darwin'] } }, ['Use o botão Instalar ou instale um runtime do iOS em Xcode > Settings > Components.'], ['darwin']),
  entry('CAPACITOR_ENVIRONMENT_REQUIRED', 'Ambiente do app', 'capacitor', 'official-setup', { configureUrl: 'https://capacitorjs.com/docs/getting-started/environment-setup' }, ['As ferramentas do app vêm das dependências do projeto; não instale globalmente.']),
  entry('IONIC_CLI_REQUIRED', 'Ferramentas do Ionic', 'ionic', 'official-setup', { configureUrl: 'https://ionicframework.com/docs/intro/cli' }, ['Use a versão declarada nas dependências do projeto.']),
  entry('UNZIP_REQUIRED', 'unzip', 'unzip', 'official-download', { installUrl: 'https://infozip.sourceforge.net/UnZip.html' }, ['Instale unzip pelo gerenciador de pacotes da distribuição.'], ['linux']),
  entry('REGISTRY_ACCESS_REQUIRED', 'Download das dependências (npm)', 'registry', 'organization-action', {}, ['Peça acesso ao time responsável e informe o token em Ajustes.']),
  entry('PROJECT_NETWORK_REQUIRED', 'Rede do projeto', 'project-network', 'organization-action', {}, ['Confira a conexão com a internet. Se o registro npm do projeto fica numa rede privada (da empresa, por VPN), conecte-se a ela.']),
  entry('CORPORATE_CA_REQUIRED', 'Certificado corporativo', 'corporate-ca', 'organization-action', {}, ['Peça à TI para instalar neste computador o certificado da empresa.']),
  entry('FIREWALL_INCOMING_REQUIRED', 'Firewall do macOS', 'firewall', 'official-setup', { configureUrl: 'https://support.apple.com/guide/mac-help/change-firewall-settings-on-mac-mh11783/mac' }, ['Permita conexões de entrada para o Mobile Runner em Ajustes do Sistema > Rede > Firewall > Opções.'], ['darwin']),
  entry('DISK_SPACE_REQUIRED', 'Espaço em disco', 'disk', 'organization-action', {}, ['Libere espaço em Ajustes: o Runner remove só o que pode ser refeito.']),
]);

const byDetector = new Map(prerequisiteCatalog.map(item => [item.detectorId, item]));
export const prerequisiteFor = detectorId => byDetector.get(detectorId) ?? null;
/** Public, value-free summary safe for errors, logs and UI; `installId` is what the Runner itself installs on this system. */
export const prerequisiteLink = (item, platform = process.platform) => item && { code: item.code, title: item.title, url: item.installUrl ?? item.configureUrl ?? null, instructions: item.instructions,
  installId: item.runnerInstall?.hostOS.includes(platform) ? item.runnerInstall.id : null };
