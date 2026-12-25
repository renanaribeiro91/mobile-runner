// @ts-check
export const APP = 'WebDriverAgentRunner-Runner.app';
export const SIGN_MS = 60 * 1000;
export const INSTALL_IDLE_MS = 60 * 1000;
/** The test libraries Xcode puts inside the app: with them inside it opens only from Xcode; without them it uses the phone's own and opens by itself (iOS 17 and later). */
export const XCODE_ONLY = /^(?:XC.*\.framework|Testing\.framework|libXCTestSwiftSupport\.dylib)$/;
/** What an app opened with devicectl receives in its environment. */
export const DIRECT_ENV_PREFIX = 'DEVICECTL_CHILD_';
/** What no other way of opening the agent solves: the person acts on the phone or installs what is missing. */
export const PERSON_SOLVES = new Set(['IOS_DEVICE_LOCKED', 'IOS_DEVELOPER_MODE_OFF', 'IOS_DEVELOPER_APP_UNTRUSTED', 'IOS_DEVICE_NOT_TRUSTED', 'IOS_DEVICE_USB_REQUIRED', 'TOOLCHAIN_MISSING']);
