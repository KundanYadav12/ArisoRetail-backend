/**
 * Migration 078: Default menu_items.available_online to 1 so menu items
 * appear dynamically on Ecommerce storefronts unless explicitly hidden.
 */

module.exports = {
  name: '078_default_menu_items_available_online',

  async up(connection) {
    console.log('[Migration 078] Updating menu_items.available_online default to 1...');
    await connection.query(
      'ALTER TABLE menu_items MODIFY COLUMN available_online TINYINT(1) NOT NULL DEFAULT 1'
    );
    const [result] = await connection.query(
      'UPDATE menu_items SET available_online = 1 WHERE available_online = 0'
    );
    console.log(`[Migration 078] Enabled available_online=1 for ${result.affectedRows} existing menu item(s).`);
  },

  async down(connection) {
    try {
      await connection.query(
        'ALTER TABLE menu_items MODIFY COLUMN available_online TINYINT(1) NOT NULL DEFAULT 0'
      );
    } catch (_) {}
  }
};

