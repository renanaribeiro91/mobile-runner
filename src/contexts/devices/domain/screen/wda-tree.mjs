// @ts-check
// WebDriverAgent `/source?format=json` to unified screen nodes. Pure: the adapter talks to WDA, this only reads what came back.
// WDA speaks points; the unified tree speaks pixels, so every rect is multiplied by the screen scale here and divided back by `toPoints`.

const SYSTEM_APPS = new Set(['com.apple.springboard', 'com.apple.PreBoard']);
/** @type {Record<string, string>} */
const ROLES = {
  Button: 'button', Link: 'link', TextField: 'textbox', SecureTextField: 'textbox', SearchField: 'textbox', Switch: 'switch', Toggle: 'switch',
  Slider: 'slider', Stepper: 'slider', Image: 'img', Icon: 'button', StaticText: 'text', TextView: 'text', WebView: 'webview', Cell: 'listitem', Table: 'list', CollectionView: 'list',
  ScrollView: 'list', NavigationBar: 'toolbar', Toolbar: 'toolbar', TabBar: 'tablist', Tab: 'tab', PickerWheel: 'combobox', Picker: 'combobox', DatePicker: 'combobox',
  Alert: 'dialog', Sheet: 'dialog', Dialog: 'dialog', Popover: 'dialog', Keyboard: 'keyboard', SegmentedControl: 'tablist', MenuItem: 'button', Menu: 'list',
};
const SCROLLING = new Set(['Table', 'CollectionView', 'ScrollView']);
const TAPPING = new Set(['Button', 'Link', 'Switch', 'Toggle', 'Icon', 'Tab', 'MenuItem', 'SegmentedControl']);
/** WDA lists the bars of what scrolls as elements with a percentage: they say nothing of the app and change while it moves. */
const SCROLL_BAR = /^(?:Vertical|Horizontal) scroll bar, \d+ pages?$|^Barra de rolagem (?:vertical|horizontal), \d+ páginas?$/i;
const EDITABLE = new Set(['TextField', 'SecureTextField', 'SearchField']);

/** @param {any} rect */
const rectOf = rect => ({ x: Number(rect?.x ?? 0), y: Number(rect?.y ?? 0), w: Number(rect?.width ?? 0), h: Number(rect?.height ?? 0) });
const scaled = (/** @type {{ x: number, y: number, w: number, h: number }} */ r, /** @type {number} */ scale) => ({ x: Math.round(r.x * scale), y: Math.round(r.y * scale), w: Math.round(r.w * scale), h: Math.round(r.h * scale) });

/** A pixel of the unified screen as the point WDA expects. @param {number} pixels @param {number} scale */
export const toPoints = (pixels, scale) => Math.round(pixels / scale * 100) / 100;

/** Whether the app in front is a system surface (lock screen, passcode), where typing into a secure field is refused. @param {string | undefined} bundleId */
export const isSystemApp = bundleId => SYSTEM_APPS.has(bundleId ?? '');

/**
 * @param {any} raw @param {{ scale: number, scope: string, screen: { w: number, h: number }, system: boolean }} context
 * @returns {any | null}
 */
function nodeOf(raw, context) {
  const type = String(raw.type ?? 'Other');
  if (type === 'ScrollBar' || SCROLL_BAR.test(String(raw.label ?? ''))) return null;
  const rect = scaled(rectOf(raw.rect), context.scale);
  const onScreen = rect.w > 0 && rect.h > 0 && rect.x < context.screen.w && rect.y < context.screen.h && rect.x + rect.w > 0 && rect.y + rect.h > 0;
  const children = type === 'Keyboard' ? [] : (raw.children ?? []).map((/** @type {any} */ child) => nodeOf(child, context)).filter(Boolean);
  if (context.scope !== 'all' && !onScreen && !children.length) return null;
  if (rect.w <= 0 || rect.h <= 0) return children.length ? { role: 'generic', rect, source: 'native', children } : null;
  const label = String(raw.label ?? '').trim(), identifier = String(raw.name ?? '').trim();
  const name = label || identifier || undefined;
  const textbox = EDITABLE.has(type);
  const traits = String(raw.traits ?? '');
  const state = /** @type {Record<string, boolean>} */ ({});
  if (raw.isEnabled === '0' || /NotEnabled/.test(traits)) state.disabled = true;
  if ((type === 'Switch' || type === 'Toggle') && raw.value === '1') state.checked = true;
  if (/Selected/.test(traits)) state.selected = true;
  if (type === 'SecureTextField') { state.secure = true; if (context.system) state.system = true; }
  if (SCROLLING.has(type)) state.scrollable = true;
  const actions = [];
  if (TAPPING.has(type) || textbox || (type !== 'Keyboard' && /\b(?:Button|Link)\b/.test(traits))) actions.push('tap');
  if (textbox) actions.push('type');
  if (SCROLLING.has(type)) actions.push('scroll');
  const keyboard = type === 'Keyboard';
  const hasValue = raw.value !== null && raw.value !== undefined && !['Switch', 'Toggle'].includes(type) && String(raw.value) !== name && !keyboard;
  return { role: ROLES[type] ?? 'generic', name: keyboard ? 'Teclado' : name, ...(hasValue ? { value: String(raw.value) } : {}), rect, source: 'native', state, actions,
    id: identifier || undefined, cls: type, children };
}

/**
 * The tree WDA printed as `{ screen, nodes }`. `scale` is pixels per point (`/wda/screen`); the root node's rect is the screen in the current orientation,
 * so a rotated device reports its rotated size. `scope: 'all'` keeps what is scrolled out of view; any other scope drops it.
 * @param {any} source the `value` of the `/source?format=json` answer
 * @param {{ scale: number, scope?: string, bundleId?: string }} options
 */
export function parseWdaSource(source, { scale, scope = 'viewport', bundleId }) {
  const root = rectOf(source?.rect);
  const screen = { w: Math.round(root.w * scale), h: Math.round(root.h * scale) };
  const context = { scale, scope, screen, system: isSystemApp(bundleId) };
  const nodes = (source?.children ?? []).map((/** @type {any} */ child) => nodeOf(child, context)).filter(Boolean);
  return { screen: { ...screen, scale, orientation: screen.w > screen.h ? 'landscape' : 'portrait' }, nodes };
}
