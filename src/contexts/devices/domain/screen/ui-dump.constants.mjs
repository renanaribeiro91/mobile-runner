// @ts-check
export const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const SYSTEM_PACKAGE = /^(android|com\.android\.(systemui|settings|permissioncontroller|packageinstaller|launcher3|inputmethod\.latin|providers\.[a-z.]+)|com\.google\.android\.(permissioncontroller|packageinstaller|inputmethod\.latin|gms)|com\.samsung\.android\.(app\.launcher|honeyboard|permissioncontroller)|com\.sec\.android\.[a-z.]+)$/;
export const DIALOG_PACKAGE = /^(android|com\.android\.(permissioncontroller|packageinstaller)|com\.google\.android\.(permissioncontroller|packageinstaller|gms))$/;
/** @type {[RegExp, string][]} */
export const ROLES = [
  [/(^|\.)(ImageButton|Button|MaterialButton|AppCompatButton|FloatingActionButton)$/, 'button'], [/(^|\.)(EditText|AutoCompleteTextView|TextInputEditText|AppCompatEditText)$/, 'textbox'],
  [/(^|\.)(CheckBox|AppCompatCheckBox|MaterialCheckBox)$/, 'checkbox'], [/(^|\.)(RadioButton|AppCompatRadioButton)$/, 'radio'], [/(^|\.)(Switch|SwitchCompat|ToggleButton|SwitchMaterial)$/, 'switch'],
  [/(^|\.)(Spinner|AppCompatSpinner)$/, 'combobox'], [/(^|\.)SeekBar$/, 'slider'], [/(^|\.)WebView$/, 'webview'], [/(^|\.)(ImageView|AppCompatImageView)$/, 'img'],
  [/(^|\.)(TextView|AppCompatTextView|MaterialTextView)$/, 'text'], [/(^|\.)(RecyclerView|ListView|GridView|ScrollView|HorizontalScrollView|NestedScrollView|ViewPager2?)$/, 'list'],
  [/(^|\.)(TabWidget|TabLayout)$/, 'tablist'], [/(^|\.)(Toolbar|ActionBar)$/, 'toolbar'],
];
