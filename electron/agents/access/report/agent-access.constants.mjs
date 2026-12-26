import { devicePaths } from '../../../../src/shared/domain/devices/device-paths.mjs';

// Labels as the phones show them in Portuguese (iOS 26 Settings strings; Android's stock Settings).
export const XIAOMI = /xiaomi|redmi|poco/i;
export const XIAOMI_STEP = 'Em Xiaomi, Redmi e POCO, ligue também Depuração USB (Configurações de segurança).';
/** One device shell line per property, each named, so the answer does not depend on which line came first: the maker as `m=` and the model as `n=`. */
export const ANDROID_IDENTITY_COMMAND = 'echo m=$(getprop ro.product.manufacturer); echo n=$(getprop ro.product.model)';
export const IDENTITY_TIMEOUT_MS = 10_000;
export const IPHONE_DEVELOPER_MODE = [`Em ${devicePaths.iphoneDeveloperMode}, ligue e reinicie o iPhone; depois de reiniciar, toque em Ativar.`, 'Se a opção não aparecer, conecte o iPhone por cabo a este Mac uma vez e abra Ajustes de novo.'];
export const MIRRORING_APP = '/System/Applications/iPhone Mirroring.app';
export const SCREEN_RECORDING_SETTINGS = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture';
export const IPHONE_UI_AUTOMATION = [`Em ${devicePaths.iphoneUiAutomation}, deixe ligado.`, 'O menu Desenvolvedor só aparece com o Modo Desenvolvedor ligado.'];
export const DEVICECTL = '/usr/bin/xcrun';
export const DETAILS_TIMEOUT_MS = 10_000;
export const RETRY_BASE_MS = 30_000;
export const RETRY_MAX_MS = 5 * 60_000;
