export const LIMIT_MS = 2 * 60 * 60 * 1000;
export const WINGET = { git: 'Git.Git', 'android-studio': 'Google.AndroidStudio' };
// apt's lists are empty on a new computer, and a broken extra repository must not stop what the main one has.
export const MANAGERS = [['apt-get', ['install', '-y'], ['update']], ['dnf', ['install', '-y']], ['zypper', ['--non-interactive', 'install']], ['pacman', ['-S', '--noconfirm']]];
