/**
 * Migration 076: Create pos_key_bindings table for configurable POS keyboard shortcuts
 */

module.exports = {
  name: '076_create_pos_key_bindings',

  async up(connection) {
    console.log('[Migration 076] Creating pos_key_bindings table...');
    await connection.query(`
      CREATE TABLE IF NOT EXISTS pos_key_bindings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        restaurant_id INT NOT NULL,
        action_id VARCHAR(64) NOT NULL,
        key_code VARCHAR(64) NOT NULL DEFAULT '',
        key_label VARCHAR(64) NOT NULL DEFAULT '',
        modifiers JSON DEFAULT NULL,
        sequence JSON DEFAULT NULL,
        context VARCHAR(16) NOT NULL DEFAULT 'pos',
        payment_mode VARCHAR(24) DEFAULT NULL,
        auto_complete TINYINT(1) NOT NULL DEFAULT 0,
        print TINYINT(1) NOT NULL DEFAULT 1,
        confirm TINYINT(1) NOT NULL DEFAULT 0,
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        preset_name VARCHAR(32) NOT NULL DEFAULT 'classic',
        separate_numpad_enter TINYINT(1) NOT NULL DEFAULT 0,
        updated_by INT DEFAULT NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_rest_action (restaurant_id, action_id),
        INDEX idx_rest_keybindings (restaurant_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    console.log('[Migration 076] pos_key_bindings table ready.');
  },

  async down(connection) {
    console.log('[Migration 076] Dropping pos_key_bindings table...');
    await connection.query('DROP TABLE IF EXISTS pos_key_bindings');
  }
};

