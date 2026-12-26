// @ts-check
export const SYSTEM_APPS = new Set(['com.apple.springboard', 'com.apple.PreBoard']);
/** @type {Record<string, string>} */
export const ROLES = {
  Button: 'button', Link: 'link', TextField: 'textbox', SecureTextField: 'textbox', SearchField: 'textbox', Switch: 'switch', Toggle: 'switch',
  Slider: 'slider', Stepper: 'slider', Image: 'img', Icon: 'button', StaticText: 'text', TextView: 'text', WebView: 'webview', Cell: 'listitem', Table: 'list', CollectionView: 'list',
  ScrollView: 'list', NavigationBar: 'toolbar', Toolbar: 'toolbar', TabBar: 'tablist', Tab: 'tab', PickerWheel: 'combobox', Picker: 'combobox', DatePicker: 'combobox',
  Alert: 'dialog', Sheet: 'dialog', Dialog: 'dialog', Popover: 'dialog', Keyboard: 'keyboard', SegmentedControl: 'tablist', MenuItem: 'button', Menu: 'list',
};
export const SCROLLING = new Set(['Table', 'CollectionView', 'ScrollView']);
export const TAPPING = new Set(['Button', 'Link', 'Switch', 'Toggle', 'Icon', 'Tab', 'MenuItem', 'SegmentedControl']);
/** WDA lists the bars of what scrolls as elements with a percentage: they say nothing of the app and change while it moves. */
export const SCROLL_BAR = /^(?:Vertical|Horizontal) scroll bar, \d+ pages?$|^Barra de rolagem (?:vertical|horizontal), \d+ páginas?$/i;
export const EDITABLE = new Set(['TextField', 'SecureTextField', 'SearchField']);
