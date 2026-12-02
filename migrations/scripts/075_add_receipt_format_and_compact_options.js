/**
 * Migration 075: Add receipt_format and Compact MRP Bill display options to receipt_settings
 *
 * Columns added to receipt_settings:
 * - receipt_format VARCHAR(32) NOT NULL DEFAULT 'standard' ('standard' | 'compact_mrp')
 * - show_address TINYINT(1) NOT NULL DEFAULT 1
 * - show_thank_you TINYINT(1) NOT NULL DEFAULT 0
 * - show_gst_summary TINYINT(1) NOT NULL DEFAULT 0
 */

module.exports = {
  name: '075_add_receipt_format_and_compact_options',

  async up(connection) {
    console.log('[Migration 075] Adding receipt_format and compact receipt toggles to receipt_settings...');

    const columns = [
      { name: 'receipt_format', spec: "VARCHAR(32) NOT NULL DEFAULT 'standard'" },
      { name: 'show_address', spec: 'TINYINT(1) NOT NULL DEFAULT 1' },
      { name: 'show_thank_you', spec: 'TINYINT(1) NOT NULL DEFAULT 0' },
      { name: 'show_gst_summary', spec: 'TINYINT(1) NOT NULL DEFAULT 0' }
    ];

    for (const col of columns) {
      const [exists] = await connection.query(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'receipt_settings' AND column_name = ?`,
        [col.name]
      );

      if (exists.length === 0) {
        await connection.query(`ALTER TABLE receipt_settings ADD COLUMN ${col.name} ${col.spec}`);
        console.log(`[Migration 075] Added column "${col.name}" to receipt_settings.`);
      } else {
        console.log(`[Migration 075] Column "${col.name}" already exists on receipt_settings.`);
      }
    }
  },

  async down(connection) {
    console.log('[Migration 075] Reverting receipt_format and compact receipt toggles...');
    for (const colName of ['receipt_format', 'show_address', 'show_thank_you', 'show_gst_summary']) {
      try {
        await connection.query(`ALTER TABLE receipt_settings DROP COLUMN ${colName}`);
      } catch (err) {
        console.warn(`[Migration 075] Error dropping ${colName}:`, err.message);
      }
    }
  }
};

