// @ts-check
/** Names of the device's own state the agent can change, by meaning. Each op lists its parameters (JSON Schema fragments), the one that guards it when it erases something, and the line the activity log gets. */
export const APP_ID = { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+$', maxLength: 200, description: 'Id do app; sem ele, o app da sessão.' };
export const PROFILES = ['gsm', 'gprs', 'edge', 'umts', 'hsdpa', 'lte', 'full'];
export const CONTENT_SIZES = ['extra-small', 'small', 'medium', 'large', 'extra-large', 'extra-extra-large', 'extra-extra-extra-large', 'accessibility-medium', 'accessibility-large', 'accessibility-extra-large', 'accessibility-extra-extra-large', 'accessibility-extra-extra-extra-large'];
export const ENVIRONMENT_KINDS = ['location', 'permissions', 'network', 'environment', 'system'];
