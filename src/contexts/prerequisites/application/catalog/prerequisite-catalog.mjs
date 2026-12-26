// @ts-check
import { freeze } from '../../../../shared/domain/errors/errors.mjs';
import { INSTALLABLE_TOOLS } from '../../../../shared/domain/devices/installable-tools.mjs';
import { REVIEWED_AT } from './prerequisite-catalog.constants.mjs';
import { HOST_SYSTEMS } from '../../../../shared/domain/devices/platforms.constants.mjs';
import { DEPENDENCY_DOWNLOAD } from '../../../toolchain/domain/check-copy.constants.mjs';

// Single source of install/docs links shown by doctor, plan errors, CLI and UI. Each entry is a PrerequisiteAction proposed/v1.
const entry = (code, title, detectorId, actionKind, urls, instructions, hostOS = HOST_SYSTEMS) =>
  ({ schemaVersion: 'proposed/v1', code, title, hostOS, detectorId, actionKind, ...urls, instructions, recheckUseCase: 'doctor.run', source: actionKind === 'organization-action' ? 'organization-approved' : 'official-curated', reviewedAt: REVIEWED_AT });

export const prerequisiteCatalog = freeze([
  entry('NODE_REQUIRED', 'Node.js', 'node', 'official-download', { installUrl: 'https://nodejs.org/en/download', configureUrl: 'https://docs.npmjs.com/downloading-and-installing-node-js-and-npm', runnerInstall: 'node' }, ['Instale a versão do Node que o projeto usa.']),
  entry('NPM_REQUIRED', 'npm', 'npm', 'official-setup', { configureUrl: 'https://docs.npmjs.com/downloading-and-installing-node-js-and-npm' }, ['O npm acompanha o Node.js; reinstale o Node se faltar.']),
  entry('GIT_REQUIRED', 'Git', 'git', 'official-download', { installUrl: 'https://git-scm.com/downloads', runnerInstall: 'git' }, ['Use o botão Instalar: o instalador é o do próprio sistema.']),
  entry('JDK_REQUIRED', 'Java (JDK)', 'jdk', 'official-download', { installUrl: 'https://adoptium.net/temurin/releases/', configureUrl: 'https://developer.android.com/build/jdks', runnerInstall: 'jdk' }, ['Use o botão Instalar: o Runner instala a versão que o projeto pede, ao lado das que você já tem.']),
  entry('ANDROID_SDK_REQUIRED', 'Android SDK', 'sdk', 'official-download', { installUrl: 'https://developer.android.com/studio', configureUrl: 'https://developer.android.com/tools/variables', runnerInstall: 'android-sdk' }, ['Use o botão Instalar: o Runner instala o Android SDK.']),
  entry('ANDROID_CMDLINE_TOOLS_REQUIRED', 'Ferramentas de linha de comando do Android', 'sdk-tools', 'official-setup', { configureUrl: 'https://developer.android.com/tools', runnerInstall: 'android-cmdline-tools' }, ['Use o botão Atualizar: o Runner adiciona as ferramentas de linha de comando ao seu Android SDK.']),
  entry('ADB_REQUIRED', 'Android SDK Platform-Tools (adb)', 'adb', 'official-download', { installUrl: 'https://developer.android.com/tools/releases/platform-tools', runnerInstall: 'android-sdk' }, ['Use o botão Instalar: o Runner instala o Android SDK com a ferramenta de aparelhos.']),
  entry('ANDROID_EMULATOR_REQUIRED', 'Android Emulator e AVD', 'emulator', 'official-setup', { configureUrl: 'https://developer.android.com/studio/run/managing-avds', runnerInstall: 'android-emulator' }, ['Use o botão Instalar: o Runner instala o emulador e cria o aparelho virtual.']),
  entry('ANDROID_STUDIO_OPTIONAL', 'Android Studio', 'android-studio', 'official-download', { installUrl: 'https://developer.android.com/studio', runnerInstall: 'android-studio' }, ['Use o botão Instalar: o Runner instala o Android Studio. É opcional: os apps rodam sem ele.']),
  entry('EMULATOR_ACCELERATION_REQUIRED', 'Aceleração do emulador', 'acceleration', 'official-setup', { configureUrl: 'https://developer.android.com/studio/run/emulator-acceleration' }, ['Ative KVM (Linux) ou WHPX (Windows).'], ['linux', 'win32']),
  entry('XCODE_REQUIRED', 'Xcode', 'xcode', 'official-download', { installUrl: 'https://developer.apple.com/xcode/', runnerInstall: 'xcode' }, ['Use o botão: o Runner abre o Xcode na App Store. Instale com a sua conta Apple, abra-o uma vez e aceite os termos.'], ['darwin']),
  entry('APPLE_ACCOUNT_REQUIRED', 'Conta Apple no Xcode', 'apple-account', 'official-setup', { configureUrl: 'https://developer.apple.com/documentation/xcode/adding-your-account-to-xcode', runnerInstall: 'xcode-open' }, ['Entre com a sua conta Apple em Xcode > Settings > Accounts. O Runner nunca vê a senha.'], ['darwin']),
  entry('COCOAPODS_REQUIRED', 'CocoaPods', 'cocoapods', 'official-setup', { configureUrl: 'https://guides.cocoapods.org/using/getting-started.html', runnerInstall: 'cocoapods' }, ['Use o botão Instalar: o Runner instala e confere o resultado.'], ['darwin']),
  entry('IOS_SIMULATOR_REQUIRED', 'Simulador do iPhone', 'simctl', 'official-setup', { configureUrl: 'https://developer.apple.com/documentation/xcode/installing-additional-simulator-runtimes', runnerInstall: 'ios-simulator-runtime' }, ['Use o botão Instalar ou instale um runtime do iOS em Xcode > Settings > Components.'], ['darwin']),
  entry('CAPACITOR_ENVIRONMENT_REQUIRED', 'Ambiente do app', 'capacitor', 'official-setup', { configureUrl: 'https://capacitorjs.com/docs/getting-started/environment-setup' }, ['As ferramentas do app vêm das dependências do projeto; não instale globalmente.']),
  entry('IONIC_CLI_REQUIRED', 'Ferramentas do Ionic', 'ionic', 'official-setup', { configureUrl: 'https://ionicframework.com/docs/intro/cli' }, ['Use a versão declarada nas dependências do projeto.']),
  entry('UNZIP_REQUIRED', 'unzip', 'unzip', 'official-download', { installUrl: 'https://infozip.sourceforge.net/UnZip.html', runnerInstall: 'unzip' }, ['Instale unzip pelo gerenciador de pacotes da distribuição.'], ['linux']),
  entry('REGISTRY_ACCESS_REQUIRED', DEPENDENCY_DOWNLOAD, 'registry', 'organization-action', {}, ['Peça acesso ao time responsável e informe o token em Ajustes.']),
  entry('PROJECT_NETWORK_REQUIRED', 'Rede do projeto', 'project-network', 'organization-action', {}, ['Confira a conexão com a internet. Se o registro npm do projeto fica numa rede privada (da empresa, por VPN), conecte-se a ela.']),
  entry('CORPORATE_CA_REQUIRED', 'Certificado corporativo', 'corporate-ca', 'organization-action', {}, ['Instale neste computador o certificado usado pelo servidor; numa empresa, quem fornece é a TI.']),
  entry('FIREWALL_INCOMING_REQUIRED', 'Firewall do macOS', 'firewall', 'official-setup', { configureUrl: 'https://support.apple.com/guide/mac-help/change-firewall-settings-on-mac-mh11783/mac' }, ['Permita conexões de entrada para o Mobile Runner em Ajustes do Sistema > Rede > Firewall > Opções.'], ['darwin']),
  entry('DISK_SPACE_REQUIRED', 'Espaço em disco', 'disk', 'organization-action', {}, ['Libere espaço em Ajustes: o Runner remove só o que pode ser refeito.']),
]);

const byDetector = new Map(prerequisiteCatalog.map(item => [item.detectorId, item]));
export const prerequisiteFor = detectorId => byDetector.get(detectorId) ?? null;
/** Public, value-free summary safe for errors, logs and UI; `installId` is what the Runner itself installs on this system. */
export const prerequisiteLink = (item, platform = process.platform) => item && { code: item.code, title: item.title, url: item.installUrl ?? item.configureUrl ?? null, instructions: item.instructions,
  installId: item.runnerInstall && INSTALLABLE_TOOLS[item.runnerInstall].hostOS.includes(platform) ? item.runnerInstall : null };
