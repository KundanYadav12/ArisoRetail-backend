/**
 * Migration 077: Add allow_negative_stock toggle to receipt_settings (default 0 / OFF)
 */

module.exports = {
  name: '077_add_allow_negative_stock',

  async up(connection) {
    console.log('[Migration 077] Adding allow_negative_stock to receipt_settings...');
    const [exists] = await connection.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'receipt_settings' AND column_name = 'allow_negative_stock'`
    );
    if (exists.length === 0) {
      await connection.query('ALTER TABLE receipt_settings ADD COLUMN allow_negative_stock TINYINT(1) NOT NULL DEFAULT 0');
      console.log('[Migration 077] Added column "allow_negative_stock" to receipt_settings.');
    }
  },

  async down(connection) {
    try {
      await connection.query('ALTER TABLE receipt_settings DROP COLUMN allow_negative_stock');
    } catch (_) {}
  }
};

