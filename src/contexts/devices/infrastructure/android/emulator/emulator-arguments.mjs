// @ts-check
/**
 * How the Runner starts an emulator. Without its own window the emulator draws on the processor unless told otherwise, and Android itself drops frames; on a Mac the graphics card is always there to ask for.
 * Windows and Linux keep the emulator's own choice: a graphics driver it does not trust can leave the screen black.
 * @param {string} name @param {{ window?: boolean, dnsServers?: string[], platform?: string }} [options]
 */
export const emulatorArguments = (name, { window = false, dnsServers = [], platform = process.platform } = {}) => ['-avd', name, '-no-boot-anim', ...(window ? [] : ['-no-window']), ...(!window && platform === 'darwin' ? ['-gpu', 'host'] : []), '-no-audio', ...(dnsServers.length ? ['-dns-server', dnsServers.join(',')] : [])];
