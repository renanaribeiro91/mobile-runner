export const SCREENS = ['Nova sessão', 'Sessões', 'Projetos', 'Agentes', 'Ajustes', 'Ajuda'];

/** What electron-builder writes on each system: its flag, the unpacked folder, the program and the packed code inside it. */
export const PACKAGES = {
  darwin: { flag: '--mac', folder: arch => `mac${arch === 'arm64' ? '-arm64' : ''}/Mobile Runner.app`, program: 'Contents/MacOS/Mobile Runner', archive: 'Contents/Resources/app.asar' },
  linux: { flag: '--linux', folder: arch => `linux${arch === 'arm64' ? '-arm64' : ''}-unpacked`, program: 'mobile-runner', archive: 'resources/app.asar' },
  win32: { flag: '--win', folder: arch => `win${arch === 'arm64' ? '-arm64' : ''}-unpacked`, program: 'Mobile Runner.exe', archive: 'resources/app.asar' },
};
