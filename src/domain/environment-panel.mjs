// @ts-check
/**
 * The Ambiente panel of the session screen, as a settings pane: groups of rows, a row being one setting (a segmented control) or a line of actions.
 * Every control is a device op of the catalog (`device-ops.mjs`), the same one the agent reaches through `device_environment` and `device_app`, so the screen
 * and the agent share one door. A control's `ops` run in order.
 * @typedef {{ id: string, label: string, ops: { kind: string, op: string, params?: Record<string, any> }[], ask?: 'confirm', hint?: string }} Control
 * @typedef {{ id: string, label: string, type: 'segments' | 'actions', danger?: boolean, controls: Control[] }} Row
 * @type {{ id: string, title: string, rows: Row[] }[]}
 */
export const ENVIRONMENT_PANEL = [
  { id: 'rede', title: 'Rede', rows: [
    { id: 'conexao', label: 'Conexão', type: 'segments', controls: [
      { id: 'offline', label: 'Sem rede', ops: [{ kind: 'network', op: 'offline', params: { enabled: true } }] },
      { id: 'slow', label: 'Lenta', hint: 'Como 3G', ops: [{ kind: 'network', op: 'throttle', params: { profile: 'umts' } }] },
      { id: 'normal', label: 'Normal', ops: [{ kind: 'network', op: 'reset' }] },
    ] },
    { id: 'wifi', label: 'Wi-Fi', type: 'segments', controls: [
      { id: 'wifi-on', label: 'Ligar', ops: [{ kind: 'network', op: 'wifi', params: { enabled: true } }] },
      { id: 'wifi-off', label: 'Desligar', ops: [{ kind: 'network', op: 'wifi', params: { enabled: false } }] },
    ] },
    { id: 'dados', label: 'Dados móveis', type: 'segments', controls: [
      { id: 'data-on', label: 'Ligar', ops: [{ kind: 'network', op: 'data', params: { enabled: true } }] },
      { id: 'data-off', label: 'Desligar', ops: [{ kind: 'network', op: 'data', params: { enabled: false } }] },
    ] },
  ] },
  // The place is typed (latitude and longitude), so it is a field of the panel, not a row of fixed cities.
  { id: 'localizacao', title: 'Localização', rows: [] },
  { id: 'texto-e-giro', title: 'Texto e giro', rows: [
    { id: 'fonte', label: 'Fonte', type: 'segments', controls: [
      { id: 'font-small', label: 'Pequena', ops: [{ kind: 'environment', op: 'font_scale', params: { scale: 0.85 } }] },
      { id: 'font-normal', label: 'Normal', ops: [{ kind: 'environment', op: 'font_scale', params: { scale: 1 } }] },
      { id: 'font-large', label: 'Grande', ops: [{ kind: 'environment', op: 'font_scale', params: { scale: 1.5 } }] },
    ] },
    { id: 'orientacao', label: 'Orientação', type: 'segments', controls: [
      { id: 'portrait', label: 'Em pé', ops: [{ kind: 'system', op: 'rotation', params: { orientation: 'portrait' } }] },
      { id: 'landscape', label: 'Deitado', ops: [{ kind: 'system', op: 'rotation', params: { orientation: 'landscape' } }] },
    ] },
  ] },
  { id: 'simular', title: 'Simular', rows: [
    { id: 'sistema-acoes', label: 'Simular', type: 'actions', controls: [
      { id: 'notify', label: 'Notificação', ops: [{ kind: 'system', op: 'notification', params: { title: 'Mobile Runner', text: 'Notificação de teste' } }] },
      { id: 'bio-ok', label: 'Biometria ok', ops: [{ kind: 'system', op: 'biometric', params: { action: 'touch' } }] },
      { id: 'bio-none', label: 'Biometria negada', ops: [{ kind: 'system', op: 'biometric', params: { action: 'remove' } }] },
    ] },
  ] },
  { id: 'app', title: 'App', rows: [
    { id: 'app-acoes', label: 'Ações', type: 'actions', controls: [
      { id: 'restart', label: 'Reiniciar', ops: [{ kind: 'app', op: 'terminate' }, { kind: 'app', op: 'launch' }] },
    ] },
  ] },
  { id: 'dados-do-app', title: 'Dados do app', rows: [
    { id: 'app-apagar', label: 'Apagar', type: 'actions', danger: true, controls: [
      { id: 'clear-data', label: 'Limpar dados', ask: 'confirm', ops: [{ kind: 'app', op: 'clear_data' }] },
      { id: 'uninstall', label: 'Desinstalar', ask: 'confirm', ops: [{ kind: 'app', op: 'uninstall' }] },
    ] },
  ] },
];

/** The permissions each platform really has (the op takes the browser's names, the Android permission names and the iOS service names), as the panel's select offers them. */
export const ENVIRONMENT_PERMISSIONS = {
  web: [['geolocation', 'Localização'], ['notifications', 'Notificações'], ['camera', 'Câmera'], ['microphone', 'Microfone'], ['clipboard', 'Área de transferência']],
  android: [['android.permission.CAMERA', 'Câmera'], ['android.permission.RECORD_AUDIO', 'Microfone'], ['android.permission.ACCESS_FINE_LOCATION', 'Localização'], ['android.permission.POST_NOTIFICATIONS', 'Notificações'],
    ['android.permission.READ_CONTACTS', 'Contatos'], ['android.permission.READ_MEDIA_IMAGES', 'Fotos']],
  ios: [['photos', 'Fotos'], ['contacts', 'Contatos'], ['calendar', 'Calendário'], ['location', 'Localização'], ['microphone', 'Microfone'], ['reminders', 'Lembretes'], ['motion', 'Movimento']],
};
/** The ops behind the place fields and the permission select: what the person types or picks fills the params. */
export const ENVIRONMENT_FIELDS = {
  place: { id: 'place', label: 'Aplicar', ops: [{ kind: 'location', op: 'set' }], params: ['latitude', 'longitude'] },
  unplace: { id: 'unplace', label: 'Remover', ops: [{ kind: 'location', op: 'clear' }] },
  grant: { id: 'grant', label: 'Conceder', ops: [{ kind: 'permissions', op: 'grant' }], param: 'permission' },
  revoke: { id: 'revoke', label: 'Retirar', ops: [{ kind: 'permissions', op: 'revoke' }], param: 'permission' },
  reset: { id: 'reset-permissions', label: 'Restaurar', ask: 'confirm', ops: [{ kind: 'permissions', op: 'reset' }] },
};
