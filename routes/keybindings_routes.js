const express = require('express');
const router = express.Router();
const { authenticateToken, enforceTenantScope } = require('../middlewares/auth_middleware');
const KeybindingsRepository = require('../repositories/keybindings_repository');
const SuperAdminRepository = require('../repositories/superadmin_repository');
const realtimeService = require('../services/realtime_service');

router.use(authenticateToken);
router.use(enforceTenantScope);

function canManageKeybindings(user) {
  if (!user) return false;
  const role = String(user.role || '').toLowerCase();
  if (['admin', 'owner', 'manager', 'super_admin', 'superadmin'].includes(role)) {
    return true;
  }
  const perms = user.permissions;
  if (Array.isArray(perms) && perms.includes('manage_keybindings')) return true;
  if (perms && typeof perms === 'object' && perms.manage_keybindings) return true;
  return false;
}

// GET /api/settings/keybindings
router.get('/', async (req, res) => {
  try {
    const restaurantId = req.user?.restaurant_id;
    if (!restaurantId) {
      return res.status(403).json({ error: 'No restaurant tenant mapped to this account.' });
    }
    const result = await KeybindingsRepository.getByRestaurantId(restaurantId);
    return res.json(result);
  } catch (err) {
    console.error('[GET /api/settings/keybindings error]', err);
    return res.status(500).json({ error: 'Failed to load keyboard shortcuts: ' + err.message });
  }
});

// PUT & POST /api/settings/keybindings
const handleSaveKeybindings = async (req, res) => {
  try {
    const restaurantId = req.user?.restaurant_id;
    if (!restaurantId) {
      return res.status(403).json({ error: 'No restaurant tenant mapped to this account.' });
    }
    if (!canManageKeybindings(req.user)) {
      return res.status(403).json({ error: 'Permission Denied: Manage keyboard shortcuts permission required.' });
    }

    const previous = await KeybindingsRepository.getByRestaurantId(restaurantId);
    const saved = await KeybindingsRepository.saveForRestaurant(restaurantId, req.user.id, req.body);

    const prevMap = new Map(previous.bindings.map(b => [b.action_id, b]));
    const changed = saved.bindings
      .filter(b => {
        const p = prevMap.get(b.action_id);
        return !p ||
          p.key_label !== b.key_label ||
          p.context !== b.context ||
          p.auto_complete !== b.auto_complete ||
          p.print !== b.print ||
          p.confirm !== b.confirm ||
          p.enabled !== b.enabled;
      })
      .map(b => `${b.action_id}: "${b.key_label || 'Unassigned'}" (${b.context}${b.auto_complete ? ', quick-pay' : ''})`);

    try {
      await SuperAdminRepository.addAuditLog(
        restaurantId,
        req.user.id,
        'KEYBINDINGS_UPDATED',
        `Keyboard shortcuts updated (${saved.preset_name}): ${changed.length > 0 ? changed.join('; ') : 'saved'}`,
        req.ip,
        {
          user_name: req.user.name || req.user.username,
          user_role: req.user.role,
          preset_name: saved.preset_name,
          changed_count: changed.length,
          changes: changed
        }
      );
    } catch (auditErr) {
      console.warn('[Keybindings Audit Log Warning]', auditErr.message);
    }

    // Real-time push to all connected Web, Windows & Mobile clients of this store
    try {
      realtimeService.broadcast(restaurantId, 'keybindings_updated', {
        preset_name: saved.preset_name,
        updated_at: saved.updated_at
      });
      realtimeService.broadcast(restaurantId, 'settings_updated', {
        domain: 'keybindings',
        updated_at: saved.updated_at
      });
    } catch (_) {}

    return res.json({
      message: 'Keyboard shortcuts saved successfully.',
      ...saved
    });
  } catch (err) {
    console.error('[PUT /api/settings/keybindings error]', err);
    return res.status(err.statusCode || 500).json({ error: err.message || 'Failed to save keyboard shortcuts.' });
  }
};

router.put('/', handleSaveKeybindings);
router.post('/', handleSaveKeybindings);

module.exports = router;

