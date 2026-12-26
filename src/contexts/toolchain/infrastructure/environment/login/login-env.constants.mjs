// @ts-check
import { ANDROID_HOMES } from '../../install/android/install-android-sdk.constants.mjs';

/** What a terminal profile (`~/.zshrc`, `~/.bash_profile`) sets that an app opened from the Dock never reads, and that native builds depend on. */
export const KEYS = new Set(['ANDROID_HOME', 'ANDROID_SDK_ROOT', ...ANDROID_HOMES, 'JAVA_HOME', 'GRADLE_USER_HOME', 'GRADLE_OPTS', 'SSH_AUTH_SOCK', 'PATH', 'NODE_EXTRA_CA_CERTS', 'JAVA_TOOL_OPTIONS', 'OVERRIDE_JAVA_VERSION']);
/** The SSH agent's address is a path on this computer, not a credential, whatever its name says. */
export const SSH_AGENT = 'SSH_AUTH_SOCK';
export const MARK = '@@runner-env@@';
export const PROFILES = ['.zshenv', '.zprofile', '.zshrc', '.zlogin', '.bash_profile', '.bashrc', '.profile'];
export const MAX_AGE_MS = 24 * 3600000;
