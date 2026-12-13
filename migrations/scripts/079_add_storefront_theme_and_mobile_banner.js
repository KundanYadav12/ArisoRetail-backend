/**
 * Migration 079: Add storefront theme style and separate mobile banner image URL
 * to restaurants for responsive Ecommerce branding.
 */

module.exports = {
  name: '079_add_storefront_theme_and_mobile_banner',

  async up(connection) {
    console.log('[Migration 079] Adding storefront theme_style and mobile banner columns...');

    const addColumnIfNotExists = async (table, column, definition) => {
      const [rows] = await connection.query(`
        SELECT column_name FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?
      `, [table, column]);
      if (rows.length === 0) {
        await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
        console.log(`[Migration 079] Added column "${column}" to table "${table}".`);
      }
    };

    await addColumnIfNotExists('restaurants', 'store_banner_mobile_url', 'VARCHAR(255) DEFAULT NULL');
    await addColumnIfNotExists('restaurants', 'store_theme_style', "VARCHAR(50) DEFAULT 'gradient-slate'");
  },

  async down(connection) {
    try {
      await connection.query('ALTER TABLE restaurants DROP COLUMN store_banner_mobile_url');
      await connection.query('ALTER TABLE restaurants DROP COLUMN store_theme_style');
    } catch (_) {}
  }
};

