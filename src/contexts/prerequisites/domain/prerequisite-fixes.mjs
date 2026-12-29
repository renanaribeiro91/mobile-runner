// @ts-check
export const fix = { darwin: 'Abra Ajustes no Mobile Runner.', win32: 'Abra Ajustes no Mobile Runner.', linux: 'Abra Ajustes no Mobile Runner.' };

export const fixes = {
  git: { darwin: 'Use o botão desta linha: o Mac abre o instalador da Apple.', win32: 'Use o botão desta linha para instalar o Git.', linux: 'Use o botão desta linha para instalar o Git.' },
  jdk: { darwin: 'Use o botão desta linha para instalar o Java.', win32: 'Use o botão desta linha para instalar o Java.', linux: 'Use o botão desta linha para instalar o Java.' },
  adb: { darwin: 'Use o botão desta linha para instalar o Android SDK.', win32: 'Use o botão desta linha para instalar o Android SDK.', linux: 'Use o botão desta linha para instalar o Android SDK.' },
  'android-studio': { darwin: 'Use o botão desta linha para instalar o Android Studio.', win32: 'Use o botão desta linha para instalar o Android Studio.', linux: 'Use o botão desta linha para instalar o Android Studio.' },
  emulator: { darwin: 'Instale o emulador Android e crie um AVD.', win32: 'Instale o emulador Android e crie um AVD.', linux: 'Instale o emulador Android e crie um AVD.' },
  xcode: { darwin: 'Instale o Xcode e conclua a configuração inicial.', win32: 'iOS requer macOS.', linux: 'iOS requer macOS.' },
  cocoapods: { darwin: 'Use o botão desta linha para instalar o CocoaPods.', win32: 'iOS requer macOS.', linux: 'iOS requer macOS.' },
  simctl: { darwin: 'Instale um runtime iOS no Xcode.', win32: 'iOS requer macOS.', linux: 'iOS requer macOS.' },
  unzip: { darwin: 'Não aplicável.', win32: 'Não aplicável.', linux: 'Use o botão desta linha para instalar o unzip.' },
};

export const macFixes = {
  git: 'Use o botão desta linha: o Mac abre o instalador da Apple e o Runner confere de novo ao terminar.',
  jdk: 'Use o botão desta linha: o Runner instala o Java que o projeto pede.',
  sdk: 'Use o botão desta linha: o Runner instala o Android SDK.',
  'sdk-tools': 'Use o botão Atualizar: o Runner adiciona as ferramentas de linha de comando ao seu Android SDK, sem mexer no resto.',
  adb: 'Use o botão desta linha: o Runner instala o Android SDK com a ferramenta de aparelhos.',
  'android-studio': 'Use o botão desta linha: o Runner instala o Android Studio.',
  emulator: 'Use o botão desta linha: o Runner instala o emulador e cria o aparelho virtual.',
  xcode: 'Use o botão desta linha: o Runner abre a App Store ou o Xcode. Conclua lá e volte; ele confere sozinho.',
  'xcode-terms': 'Use o botão desta linha: você lê e aceita os termos aqui, e o Mac pede a senha de um administrador.',
  'apple-account': 'Use o botão desta linha: o Runner abre o Xcode. Entre com a sua conta Apple em Settings > Accounts e volte; ele confere sozinho.',
  cocoapods: 'Use o botão desta linha: o Runner instala o CocoaPods.',
  simctl: 'Use o botão desta linha para instalar o runtime do simulador.',
  node: 'O Runner usa a versão do Node que cada projeto pede; se faltar, use o botão Instalar que aparece na verificação.',
  registry: 'Confira a conexão (e a VPN, se o registro for de uma rede privada) e informe o token do registro npm em Ajustes. Depois, teste a conexão.',
  'corporate-ca': 'Instale neste computador o certificado usado pelo servidor (numa empresa, quem fornece é a TI) e verifique de novo.',
  firewall: 'Na primeira vez que um iPhone ou outro aparelho abrir o app pelo Runner, o macOS pode perguntar se o Mobile Runner pode aceitar conexões de entrada: clique em Permitir. Se já negou, libere em Ajustes do Sistema > Rede > Firewall > Opções.',
  disk: 'Em Ajustes, Liberar espaço remove o que pode ser refeito.',
};

/** What the Runner does the same way on every system: one text for all of them. */
const SAME_EVERYWHERE = ['sdk', 'sdk-tools', 'node', 'registry', 'corporate-ca', 'disk'];
const elsewhere = id => SAME_EVERYWHERE.includes(id) ? { win32: macFixes[id], linux: macFixes[id] } : fix;

export const macFix = id => ({ ...(fixes[id] ?? elsewhere(id)), darwin: macFixes[id] ?? fix.darwin });
