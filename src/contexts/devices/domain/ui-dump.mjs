// @ts-check
// `uiautomator dump` XML to unified screen nodes. Pure: the adapter runs adb, this only reads what came back.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const SYSTEM_PACKAGE = /^(android|com\.android\.(systemui|settings|permissioncontroller|packageinstaller|launcher3|inputmethod\.latin|providers\.[a-z.]+)|com\.google\.android\.(permissioncontroller|packageinstaller|inputmethod\.latin|gms)|com\.samsung\.android\.(app\.launcher|honeyboard|permissioncontroller)|com\.sec\.android\.[a-z.]+)$/;
const DIALOG_PACKAGE = /^(android|com\.android\.(permissioncontroller|packageinstaller)|com\.google\.android\.(permissioncontroller|packageinstaller|gms))$/;
/** @type {[RegExp, string][]} */
const ROLES = [
  [/(^|\.)(ImageButton|Button|MaterialButton|AppCompatButton|FloatingActionButton)$/, 'button'], [/(^|\.)(EditText|AutoCompleteTextView|TextInputEditText|AppCompatEditText)$/, 'textbox'],
  [/(^|\.)(CheckBox|AppCompatCheckBox|MaterialCheckBox)$/, 'checkbox'], [/(^|\.)(RadioButton|AppCompatRadioButton)$/, 'radio'], [/(^|\.)(Switch|SwitchCompat|ToggleButton|SwitchMaterial)$/, 'switch'],
  [/(^|\.)(Spinner|AppCompatSpinner)$/, 'combobox'], [/(^|\.)SeekBar$/, 'slider'], [/(^|\.)WebView$/, 'webview'], [/(^|\.)(ImageView|AppCompatImageView)$/, 'img'],
  [/(^|\.)(TextView|AppCompatTextView|MaterialTextView)$/, 'text'], [/(^|\.)(RecyclerView|ListView|GridView|ScrollView|HorizontalScrollView|NestedScrollView|ViewPager2?)$/, 'list'],
  [/(^|\.)(TabWidget|TabLayout)$/, 'tablist'], [/(^|\.)(Toolbar|ActionBar)$/, 'toolbar'],
];

/** @param {string} value */
const decode = value => value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_all, hex, dec, name) => hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITIES[/** @type {keyof typeof ENTITIES} */ (name.toLowerCase())]);

/** @param {string} source */
function attributesOf(source) {
  /** @type {Record<string, string>} */
  const attributes = {};
  for (const [, key, value] of source.matchAll(/([\w:-]+)="([^"]*)"/g)) attributes[key] = decode(value);
  return attributes;
}

/** @param {Record<string, string>} item */
function nodeOf(item) {
  const bounds = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(item.bounds ?? '');
  const [left, top, right, bottom] = bounds ? bounds.slice(1).map(Number) : [0, 0, 0, 0];
  const cls = item.class ?? '';
  const known = ROLES.find(([pattern]) => pattern.test(cls))?.[1];
  const clickable = item.clickable === 'true' || item['long-clickable'] === 'true';
  const role = known ?? (clickable ? 'button' : 'generic');
  const text = item.text ?? '', desc = item['content-desc'] ?? '', id = item['resource-id'] ?? '';
  const textbox = role === 'textbox';
  const state = {};
  if (item.enabled === 'false') /** @type {any} */ (state).disabled = true;
  for (const [flag, attribute] of [['focused', 'focused'], ['checked', 'checked'], ['selected', 'selected'], ['scrollable', 'scrollable']]) if (item[attribute] === 'true') /** @type {any} */ (state)[flag] = true;
  if (item.password === 'true') /** @type {any} */ (state).secure = true;
  if (SYSTEM_PACKAGE.test(item.package ?? '')) /** @type {any} */ (state).system = true;
  if (DIALOG_PACKAGE.test(item.package ?? '')) /** @type {any} */ (state).dialog = true;
  const actions = [];
  if (clickable || ['button', 'checkbox', 'radio', 'switch', 'combobox'].includes(role)) actions.push('tap');
  if (textbox) actions.push('type');
  if (item.scrollable === 'true') actions.push('scroll');
  return { role, name: textbox ? desc || id.split('/').pop() || undefined : text || desc || undefined, value: textbox && text ? text : undefined,
    rect: { x: left, y: top, w: Math.max(0, right - left), h: Math.max(0, bottom - top) }, source: 'native', state, actions, id: id || undefined, cls: cls.split('.').pop() || undefined,
    displayed: item.displayed !== 'false', children: /** @type {any[]} */ ([]) };
}

/**
 * The XML (with whatever adb printed around it) as `{ screen, nodes }`, or `{ error }` when uiautomator printed a failure instead of a hierarchy.
 * `error` is `IDLE` (the screen never settles: animation, video), `NO_ROOT` or `EMPTY`.
 * @param {string} output
 */
export function parseUiDump(output) {
  if (/could not get idle state/i.test(output) && !/<hierarchy/.test(output)) return { error: 'IDLE' };
  if (/null root node/i.test(output) && !/<hierarchy/.test(output)) return { error: 'NO_ROOT' };
  const start = output.indexOf('<hierarchy');
  if (start < 0) return { error: 'EMPTY' };
  const xml = output.slice(start);
  const roots = /** @type {any[]} */ ([]);
  const stack = /** @type {any[]} */ ([]);
  const rotation = Number(/<hierarchy[^>]*\brotation="(\d)"/.exec(xml)?.[1] ?? 0);
  for (const [, closing, source, selfClosing] of xml.matchAll(/<(\/)?node\b([^>]*?)(\/)?>/g)) {
    if (closing) { stack.pop(); continue; }
    const node = nodeOf(attributesOf(source));
    (stack.length ? stack[stack.length - 1].children : roots).push(node);
    if (!selfClosing) stack.push(node);
  }
  const keep = (/** @type {any[]} */ nodes) => nodes.filter(node => node.displayed && (node.rect.w > 0 && node.rect.h > 0)).map(({ displayed: _displayed, ...node }) => ({ ...node, children: keep(node.children) }));
  const nodes = keep(roots);
  const first = nodes[0]?.rect;
  const screen = first ? { w: first.x + first.w, h: first.y + first.h, orientation: first.w > first.h ? 'landscape' : 'portrait', rotation } : undefined;
  return { screen, nodes };
}

/**
 * The on-screen keyboard from the `type=ime` lines of `dumpsys window` (uiautomator does not list the keyboard's window, and `mInputShown` stays true for a keyboard
 * that is only asked for): its place while the system says it is visible, as a node like the one the iPhone tree has, else `undefined`.
 * @param {string} output
 * @returns {{ role: 'keyboard', name: string, rect: { x: number, y: number, w: number, h: number }, source: 'native', state: object, actions: string[], children: any[] } | undefined}
 */
export function keyboardNode(output) {
  for (const line of output.split('\n')) {
    const found = /type=ime frame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\].*?visible=(true|false)/.exec(line);
    if (!found || found[5] !== 'true') continue;
    const [left, top, right, bottom] = found.slice(1, 5).map(Number);
    if (right > left && bottom > top) return { role: 'keyboard', name: 'Teclado', rect: { x: left, y: top, w: right - left, h: bottom - top }, source: 'native', state: {}, actions: [], children: [] };
  }
  return undefined;
}

/**
 * The area a notification banner takes from the app, from the input windows Android lists (`dumpsys input`). Without a banner the notification window
 * takes no touch; with the notification drawer open it takes the whole screen, and then the drawer itself is what is being used.
 * @param {string} windows @param {{ w: number, h: number }} screen
 * @returns {{ x: number, y: number, w: number, h: number } | undefined}
 */
export function bannerArea(windows, screen) {
  const found = /NotificationShade'.*?touchableRegion=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(windows);
  if (!found) return undefined;
  const [left, top, right, bottom] = found.slice(1).map(Number);
  return right > left && bottom > top && bottom < screen.h ? { x: left, y: top, w: right - left, h: bottom - top } : undefined;
}
