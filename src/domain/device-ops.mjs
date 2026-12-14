// @ts-check
import { RunnerError } from './errors.mjs';

/** Names of the device's own state the agent can change, by meaning. Each op lists its parameters (JSON Schema fragments), the one that guards it when it erases something, and the line the activity log gets. */
const APP_ID = { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+$', maxLength: 200, description: 'Id do app; sem ele, o app da sessão.' };
const PROFILES = ['gsm', 'gprs', 'edge', 'umts', 'hsdpa', 'lte', 'full'];
/** @param {Record<string, any>} props @param {{ required?: string[], guard?: string, label: string }} options */
const op = (props, { required = [], guard, label }) => ({ props, required, ...(guard ? { guard } : {}), label });
const CONTENT_SIZES = ['extra-small', 'small', 'medium', 'large', 'extra-large', 'extra-extra-large', 'extra-extra-extra-large', 'accessibility-medium', 'accessibility-large', 'accessibility-extra-large', 'accessibility-extra-extra-large', 'accessibility-extra-extra-extra-large'];
const enabled = { type: 'boolean', description: 'true liga, false desliga.' };

export const DEVICE_OPS = {
  app: {
    launch: op({ app: APP_ID }, { label: 'Abriu o app' }),
    terminate: op({ app: APP_ID }, { label: 'Fechou o app' }),
    relaunch: op({ app: APP_ID }, { label: 'Abriu o app de novo' }),
    install: op({ path: { type: 'string', pattern: '^/.+\\.(apk|app|ipa)$', maxLength: 1024, description: 'Caminho absoluto de um .apk (Android), de um .app (Simulador do iOS) ou de um .ipa ou .app (iPhone).' } }, { required: ['path'], label: 'Instalou um app' }),
    uninstall: op({ app: APP_ID }, { guard: 'uninstall', label: 'Desinstalou o app' }),
    clear_data: op({ app: APP_ID }, { guard: 'clear_data', label: 'Limpou os dados do app' }),
    state: op({ app: APP_ID }, { label: 'Consultou o estado do app' }),
    list: op({}, { label: 'Listou os apps' }),
    open_url: op({ url: { type: 'string', pattern: '^https?://\\S+$', maxLength: 2048 } }, { required: ['url'], label: 'Abriu um endereço' }),
  },
  location: {
    set: op({ latitude: { type: 'number', minimum: -90, maximum: 90 }, longitude: { type: 'number', minimum: -180, maximum: 180 } }, { required: ['latitude', 'longitude'], label: 'Mudou a localização' }),
    clear: op({}, { label: 'Tirou a localização simulada' }),
  },
  permissions: {
    grant: op({ app: APP_ID, permission: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_.-]*$', maxLength: 120, description: 'Android: nome completo (android.permission.CAMERA). iOS: calendar, contacts, contacts-limited, location, location-always, photos, photos-add, media-library, microphone, motion, reminders, siri ou all. Web: geolocation, notifications, camera, microphone, clipboard.' } }, { required: ['permission'], label: 'Concedeu uma permissão' }),
    revoke: op({ app: APP_ID, permission: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_.-]*$', maxLength: 120 } }, { required: ['permission'], label: 'Retirou uma permissão' }),
    reset: op({}, { guard: 'reset_permissions', label: 'Restaurou as permissões' }),
  },
  network: {
    offline: op({ enabled }, { required: ['enabled'], label: 'Mudou o modo sem rede' }),
    wifi: op({ enabled }, { required: ['enabled'], label: 'Mudou o Wi-Fi' }),
    data: op({ enabled }, { required: ['enabled'], label: 'Mudou os dados móveis' }),
    throttle: op({ profile: { enum: PROFILES, description: 'Perfil de velocidade do emulador.' }, downloadKbps: { type: 'number', minimum: 1, maximum: 1000000 }, uploadKbps: { type: 'number', minimum: 1, maximum: 1000000 },
      latencyMs: { type: 'integer', minimum: 0, maximum: 60000 } }, { label: 'Limitou a rede' }),
    reset: op({}, { label: 'Restaurou a rede' }),
  },
  environment: {
    font_scale: op({ scale: { type: 'number', minimum: 0.5, maximum: 3 } }, { required: ['scale'], label: 'Mudou o tamanho da fonte' }),
    content_size: op({ size: { enum: CONTENT_SIZES, description: 'Categoria de tamanho de texto do iOS.' } }, { required: ['size'], label: 'Mudou o tamanho do texto' }),
    display: op({ width: { type: 'integer', minimum: 200, maximum: 10000 }, height: { type: 'integer', minimum: 200, maximum: 10000 }, density: { type: 'integer', minimum: 72, maximum: 1000, description: 'Só no Android.' } }, { required: ['width', 'height'], label: 'Mudou o tamanho da tela' }),
    display_reset: op({}, { label: 'Restaurou o tamanho da tela' }),
    viewport: op({ preset: { type: 'string', pattern: '^[a-z0-9-]{2,40}$', description: 'Id de um aparelho do catálogo (ex.: iphone-17); largura, altura e o resto, se vierem, valem por cima.' },
      width: { type: 'integer', minimum: 200, maximum: 10000 }, height: { type: 'integer', minimum: 200, maximum: 10000 },
      deviceScaleFactor: { type: 'number', minimum: 1, maximum: 5, description: 'Densidade de pixels (DPR).' }, mobile: { type: 'boolean' }, touch: { type: 'boolean', description: 'Emula toque.' },
      userAgent: { type: 'string', minLength: 1, maxLength: 500 }, scale: { type: 'number', minimum: 0.1, maximum: 2, description: 'Zoom da imagem, sem mudar o layout.' },
      fit: { type: 'boolean', description: 'Diminui o zoom até a página inteira caber na janela do navegador (vale mais que scale).' } }, { label: 'Mudou o tamanho da página' }),
    viewport_reset: op({}, { label: 'Restaurou o tamanho da página' }),
  },
  system: {
    rotation: op({ orientation: { enum: ['portrait', 'landscape', 'auto'] } }, { required: ['orientation'], label: 'Girou a tela' }),
    notification: op({ app: APP_ID, title: { type: 'string', maxLength: 100 }, text: { type: 'string', minLength: 1, maxLength: 300 } }, { required: ['text'], label: 'Enviou uma notificação' }),
    status_bar: op({ time: { type: 'string', maxLength: 40, description: 'Hora fixa, ex.: 9:41 ou uma data ISO.' }, batteryLevel: { type: 'integer', minimum: 0, maximum: 100 }, batteryState: { enum: ['charging', 'charged', 'discharging'] },
      wifiBars: { type: 'integer', minimum: 0, maximum: 3 }, cellularBars: { type: 'integer', minimum: 0, maximum: 4 }, dataNetwork: { enum: ['hide', 'wifi', '3g', '4g', 'lte', 'lte-a', 'lte+', '5g', '5g+', '5g-uwb', '5g-uc'] },
      operatorName: { type: 'string', maxLength: 40 } }, { label: 'Fixou a barra de status' }),
    status_bar_clear: op({}, { label: 'Soltou a barra de status' }),
    biometric: op({ action: { enum: ['touch', 'remove'] }, id: { type: 'integer', minimum: 1, maximum: 10 } }, { required: ['action'], label: 'Simulou a biometria' }),
  },
};

export const ENVIRONMENT_KINDS = ['location', 'permissions', 'network', 'environment', 'system'];
export const opKey = (/** @type {string} */ kind, /** @type {string} */ name) => `${kind}.${name}`;
export const allOpKeys = () => Object.entries(DEVICE_OPS).flatMap(([kind, ops]) => Object.keys(ops).map(name => opKey(kind, name)));

/** The JSON Schema of one op's `params`, for the tool definition. */
export function paramsSchema(/** @type {string} */ kind, /** @type {string} */ name) {
  const spec = /** @type {any} */ (DEVICE_OPS)[kind][name];
  return { type: 'object', properties: spec.props, ...(spec.required.length ? { required: spec.required } : {}), additionalProperties: false };
}

function accepts(/** @type {any} */ schema, /** @type {any} */ value) {
  if (schema.enum) return schema.enum.includes(value);
  if (schema.type === 'boolean') return typeof value === 'boolean';
  if (schema.type === 'string') return typeof value === 'string' && value.length >= (schema.minLength ?? 0) && value.length <= (schema.maxLength ?? Infinity) && (!schema.pattern || new RegExp(schema.pattern).test(value));
  if (schema.type === 'number' || schema.type === 'integer') return typeof value === 'number' && Number.isFinite(value) && (schema.type === 'number' || Number.isInteger(value)) && value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity);
  return false;
}

/** The params of a `kind`+`op`, or ARGUMENT_INVALID saying which one is wrong. @returns {Record<string, any>} */
export function validateParams(/** @type {string} */ kind, /** @type {string} */ name, /** @type {any} */ params = {}) {
  const spec = /** @type {any} */ (DEVICE_OPS)[kind]?.[name];
  if (!spec) throw new RunnerError('ARGUMENT_INVALID', { reason: `Operação desconhecida: ${kind}.${name}.` });
  if (!params || typeof params !== 'object' || Array.isArray(params)) throw new RunnerError('ARGUMENT_INVALID', { reason: 'params deve ser um objeto.' });
  for (const field of spec.required) if (params[field] === undefined) throw new RunnerError('ARGUMENT_INVALID', { reason: `Falta o parâmetro ${field}.` });
  for (const [field, value] of Object.entries(params)) {
    if (!spec.props[field]) throw new RunnerError('ARGUMENT_INVALID', { reason: `O parâmetro ${field} não existe em ${kind}.${name}.` });
    if (!accepts(spec.props[field], value)) throw new RunnerError('ARGUMENT_INVALID', { reason: `O valor de ${field} não é válido.` });
  }
  return params;
}
