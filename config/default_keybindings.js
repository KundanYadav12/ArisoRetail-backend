const ALLOWED_CONTEXTS = ['pos', 'checkout', 'both'];
const ALLOWED_PAYMENT_MODES = ['cash', 'upi', 'card', 'credit', 'bank', null];

const RESERVED_COMBOS = [
  { ctrl: true, alt: false, shift: false, codes: ['KeyW', 'KeyT', 'KeyN'], label: 'Ctrl+W / Ctrl+T / Ctrl+N (Browser tab/window)' },
  { ctrl: false, alt: true, shift: false, codes: ['F4'], label: 'Alt+F4 (Close OS window)' },
  { ctrl: true, alt: true, shift: false, codes: ['Delete', 'NumpadDecimal'], label: 'Ctrl+Alt+Del (OS security)' }
];

const DEFAULT_KEYBINDINGS = [
  {
    action_id: 'open_checkout',
    label: 'Open checkout',
    key_code: 'F8',
    key_label: 'F8',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'pos',
    payment_mode: null,
    auto_complete: false,
    print: true,
    confirm: false,
    enabled: true
  },
  {
    action_id: 'pay_cash',
    label: 'Pay Cash',
    key_code: 'F9',
    key_label: 'F9',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'both',
    payment_mode: 'cash',
    auto_complete: true,
    print: true,
    confirm: false,
    enabled: true
  },
  {
    action_id: 'pay_upi',
    label: 'Pay UPI',
    key_code: 'F10',
    key_label: 'F10',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'both',
    payment_mode: 'upi',
    auto_complete: true,
    print: true,
    confirm: false,
    enabled: true
  },
  {
    action_id: 'pay_card',
    label: 'Pay Card',
    key_code: 'F11',
    key_label: 'F11',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'both',
    payment_mode: 'card',
    auto_complete: true,
    print: true,
    confirm: false,
    enabled: true
  },
  {
    action_id: 'pay_credit',
    label: 'Pay Credit / Due',
    key_code: '',
    key_label: '',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'both',
    payment_mode: 'credit',
    auto_complete: false,
    print: true,
    confirm: true,
    enabled: true
  },
  {
    action_id: 'complete_sale_print',
    label: 'Complete sale & print receipt',
    key_code: 'F12',
    key_label: 'F12',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'both',
    payment_mode: null,
    auto_complete: true,
    print: true,
    confirm: false,
    enabled: true
  },
  {
    action_id: 'complete_sale_no_print',
    label: 'Complete sale without print',
    key_code: '',
    key_label: '',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'checkout',
    payment_mode: null,
    auto_complete: true,
    print: false,
    confirm: false,
    enabled: true
  },
  {
    action_id: 'reprint_last_receipt',
    label: 'Reprint last receipt',
    key_code: '',
    key_label: '',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'pos',
    payment_mode: null,
    auto_complete: false,
    print: true,
    confirm: false,
    enabled: true
  },
  {
    action_id: 'hold_receipt',
    label: 'Hold receipt',
    key_code: 'F7',
    key_label: 'F7',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'pos',
    payment_mode: null,
    auto_complete: false,
    print: false,
    confirm: false,
    enabled: true
  },
  {
    action_id: 'focus_search',
    label: 'Focus search',
    key_code: 'F2',
    key_label: 'F2',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'pos',
    payment_mode: null,
    auto_complete: false,
    print: false,
    confirm: false,
    enabled: true
  },
  {
    action_id: 'focus_cart',
    label: 'Focus cart',
    key_code: 'F3',
    key_label: 'F3',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'pos',
    payment_mode: null,
    auto_complete: false,
    print: false,
    confirm: false,
    enabled: true
  },
  {
    action_id: 'clear_cart',
    label: 'Clear cart / Close modal',
    key_code: 'Escape',
    key_label: 'Esc',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'both',
    payment_mode: null,
    auto_complete: false,
    print: false,
    confirm: false,
    enabled: true
  },
  {
    action_id: 'open_item',
    label: 'Open Item',
    key_code: 'F1',
    key_label: 'F1',
    modifiers: { ctrl: false, alt: false, shift: false },
    sequence: null,
    context: 'pos',
    payment_mode: null,
    auto_complete: false,
    print: false,
    confirm: false,
    enabled: true
  }
];

module.exports = {
  DEFAULT_KEYBINDINGS,
  ALLOWED_CONTEXTS,
  ALLOWED_PAYMENT_MODES,
  RESERVED_COMBOS
};

