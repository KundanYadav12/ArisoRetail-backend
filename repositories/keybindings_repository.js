const pool = require('../config/db');
const {
  DEFAULT_KEYBINDINGS,
  ALLOWED_CONTEXTS,
  ALLOWED_PAYMENT_MODES,
  RESERVED_COMBOS
} = require('../config/default_keybindings');

function parseJsonSafe(val, fallback = null) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch (_) {
    return fallback;
  }
}

function normalizeModifiers(mod) {
  const m = mod && typeof mod === 'object' ? mod : {};
  return {
    ctrl: Boolean(m.ctrl),
    alt: Boolean(m.alt),
    shift: Boolean(m.shift)
  };
}

function buildComboSignature(binding, separateNumpadEnter = false) {
  if (!binding || !binding.enabled || !binding.key_code) return null;
  let code = binding.key_code;
  if (!separateNumpadEnter && code === 'NumpadEnter') code = 'Enter';
  const mod = normalizeModifiers(binding.modifiers);
  const seq = binding.sequence && binding.sequence.key_code
    ? `${binding.sequence.modifiers?.ctrl ? 'C' : ''}${binding.sequence.modifiers?.alt ? 'A' : ''}${binding.sequence.modifiers?.shift ? 'S' : ''}:${(!separateNumpadEnter && binding.sequence.key_code === 'NumpadEnter') ? 'Enter' : binding.sequence.key_code}`
    : '';
  return `${mod.ctrl ? 'C' : ''}${mod.alt ? 'A' : ''}${mod.shift ? 'S' : ''}:${code}|${seq}`;
}

function contextsOverlap(c1, c2) {
  if (c1 === 'both' || c2 === 'both') return true;
  return c1 === c2;
}

class KeybindingsRepository {
  static validateBindings(bindings = [], separateNumpadEnter = false) {
    if (!Array.isArray(bindings)) {
      return { valid: false, error: 'bindings must be an array.' };
    }

    const enabledWithKey = [];
    for (const b of bindings) {
      if (!b || !b.action_id) {
        return { valid: false, error: 'Each binding must include action_id.' };
      }
      if (b.context && !ALLOWED_CONTEXTS.includes(b.context)) {
        return { valid: false, error: `Invalid context "${b.context}" for ${b.action_id}.` };
      }
      if (b.payment_mode !== undefined && b.payment_mode !== null && !ALLOWED_PAYMENT_MODES.includes(b.payment_mode)) {
        return { valid: false, error: `Invalid payment_mode "${b.payment_mode}" for ${b.action_id}.` };
      }

      if (b.enabled !== false && b.key_code) {
        const mod = normalizeModifiers(b.modifiers);
        for (const resCombo of RESERVED_COMBOS) {
          if (
            mod.ctrl === resCombo.ctrl &&
            mod.alt === resCombo.alt &&
            mod.shift === resCombo.shift &&
            resCombo.codes.includes(b.key_code)
          ) {
            return {
              valid: false,
              error: `Key "${b.key_label || b.key_code}" is reserved by the browser/OS (${resCombo.label}) and cannot be bound.`
            };
          }
        }

        const sig = buildComboSignature({ ...b, enabled: true }, separateNumpadEnter);
        for (const prev of enabledWithKey) {
          if (prev.sig === sig && contextsOverlap(prev.context, b.context || 'pos')) {
            return {
              valid: false,
              error: `Duplicate key "${b.key_label || b.key_code}" conflicts with "${prev.label || prev.action_id}" in the same context.`
            };
          }
        }
        enabledWithKey.push({
          action_id: b.action_id,
          label: b.label,
          context: b.context || 'pos',
          sig
        });
      }
    }

    return { valid: true };
  }

  static async getByRestaurantId(restaurantId) {
    const [rows] = await pool.query(
      'SELECT * FROM pos_key_bindings WHERE restaurant_id = ? ORDER BY id ASC',
      [restaurantId]
    );

    if (rows.length === 0) {
      return {
        bindings: DEFAULT_KEYBINDINGS.map(b => ({ ...b })),
        preset_name: 'classic',
        separate_numpad_enter: false,
        is_custom: false,
        updated_at: null
      };
    }

    const rowMap = new Map(rows.map(r => [r.action_id, r]));
    let maxUpdatedAt = null;
    let presetName = rows[0].preset_name || 'classic';
    let separateNumpadEnter = Boolean(rows[0].separate_numpad_enter);

    const merged = DEFAULT_KEYBINDINGS.map(def => {
      const saved = rowMap.get(def.action_id);
      if (!saved) return { ...def };
      if (saved.updated_at && (!maxUpdatedAt || new Date(saved.updated_at) > new Date(maxUpdatedAt))) {
        maxUpdatedAt = saved.updated_at;
      }
      return {
        action_id: def.action_id,
        label: def.label,
        key_code: saved.key_code || '',
        key_label: saved.key_label || '',
        modifiers: normalizeModifiers(parseJsonSafe(saved.modifiers, def.modifiers)),
        sequence: parseJsonSafe(saved.sequence, null),
        context: ALLOWED_CONTEXTS.includes(saved.context) ? saved.context : def.context,
        payment_mode: saved.payment_mode !== undefined ? saved.payment_mode : def.payment_mode,
        auto_complete: Boolean(saved.auto_complete),
        print: Boolean(saved.print),
        confirm: Boolean(saved.confirm),
        enabled: Boolean(saved.enabled)
      };
    });

    return {
      bindings: merged,
      preset_name: presetName,
      separate_numpad_enter: separateNumpadEnter,
      is_custom: true,
      updated_at: maxUpdatedAt
    };
  }

  static async saveForRestaurant(restaurantId, userId, payload = {}) {
    const bindings = Array.isArray(payload.bindings) ? payload.bindings : DEFAULT_KEYBINDINGS;
    const presetName = String(payload.preset_name || 'custom').slice(0, 32);
    const separateNumpadEnter = Boolean(payload.separate_numpad_enter);

    const validation = this.validateBindings(bindings, separateNumpadEnter);
    if (!validation.valid) {
      const err = new Error(validation.error);
      err.statusCode = 400;
      throw err;
    }

    const defMap = new Map(DEFAULT_KEYBINDINGS.map(d => [d.action_id, d]));

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const b of bindings) {
        const def = defMap.get(b.action_id) || {};
        const modifiers = normalizeModifiers(b.modifiers);
        const sequence = b.sequence && b.sequence.key_code ? b.sequence : null;
        await conn.query(
          `INSERT INTO pos_key_bindings (
            restaurant_id, action_id, key_code, key_label, modifiers, sequence,
            context, payment_mode, auto_complete, print, confirm, enabled,
            preset_name, separate_numpad_enter, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            key_code = VALUES(key_code),
            key_label = VALUES(key_label),
            modifiers = VALUES(modifiers),
            sequence = VALUES(sequence),
            context = VALUES(context),
            payment_mode = VALUES(payment_mode),
            auto_complete = VALUES(auto_complete),
            print = VALUES(print),
            confirm = VALUES(confirm),
            enabled = VALUES(enabled),
            preset_name = VALUES(preset_name),
            separate_numpad_enter = VALUES(separate_numpad_enter),
            updated_by = VALUES(updated_by),
            updated_at = NOW()`,
          [
            restaurantId,
            b.action_id,
            String(b.key_code || '').slice(0, 64),
            String(b.key_label || '').slice(0, 64),
            JSON.stringify(modifiers),
            sequence ? JSON.stringify(sequence) : null,
            ALLOWED_CONTEXTS.includes(b.context) ? b.context : (def.context || 'pos'),
            b.payment_mode !== undefined ? b.payment_mode : (def.payment_mode ?? null),
            b.auto_complete ? 1 : 0,
            b.print !== false ? 1 : 0,
            b.confirm ? 1 : 0,
            b.enabled !== false ? 1 : 0,
            presetName,
            separateNumpadEnter ? 1 : 0,
            userId || null
          ]
        );
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return await this.getByRestaurantId(restaurantId);
  }
}

module.exports = KeybindingsRepository;

