// @ts-check
export const TAGS = ['wm_set_resumed_activity', 'am_set_resumed_activity', 'am_crash', 'am_anr'];
/** @type {[RegExp, string][]} */
export const PLACES = [[/permissioncontroller|packageinstaller/i, 'permission'], [/camera/i, 'camera'], [/photopicker|providers\.media|gallery|photos/i, 'gallery'], [/documentsui/i, 'files'],
  [/chrome|browser|firefox|opera|emmx/i, 'browser'], [/settings/i, 'settings'], [/launcher|quickstep/i, 'home']];
export const NAMES = /** @type {Record<string, string>} */ ({ CAMERA: 'câmera', RECORD_AUDIO: 'microfone', ACCESS_FINE_LOCATION: 'localização', ACCESS_COARSE_LOCATION: 'localização', POST_NOTIFICATIONS: 'notificações', READ_CONTACTS: 'contatos',
  READ_MEDIA_IMAGES: 'fotos', READ_MEDIA_VISUAL_USER_SELECTED: 'fotos', READ_EXTERNAL_STORAGE: 'arquivos', CALL_PHONE: 'telefone', READ_CALENDAR: 'agenda', BLUETOOTH_CONNECT: 'Bluetooth' });
