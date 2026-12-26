const MenuRepository = require('../repositories/menu_repository');
const SuperAdminRepository = require('../repositories/superadmin_repository');
const { notify: rtNotify } = require('../services/realtime_service');
const ItemStockSync = require('../services/item_stock_sync_service');

// Normalise a POS unit type value from the UI/API into PCS | WEIGHT | SERIAL (or null if absent)
const resolvePosUnitType = (body) => {
  const raw = body && (body.pos_unit_type || body.posUnitType);
  if (raw === undefined || raw === null || raw === '') return null;
  const s = String(raw).toUpperCase().trim().replace(/[\s_-]+/g, ' ');
  if (s === 'SERIAL' || s === 'SERIAL NUMBER' || s === 'SERIAL NUMBERS') return 'SERIAL';
  if (s === 'WEIGHT') return 'WEIGHT';
  if (s === 'PCS' || s === 'PIECE' || s === 'PIECES') return 'PCS';
  return null;
};

const displayItemType = (item, isWeight) => {
  const t = String(item.pos_unit_type || '').toUpperCase();
  if (t === 'SERIAL') return 'SERIAL';
  return isWeight ? 'WEIGHT' : 'PCS';
};

class MenuController {
  static async getAll(req, res) {
    try {
      const restaurantId = req.user?.restaurant_id;
      if (!restaurantId) {
        const isSuperAdmin = req.user && (req.user.role === 'super_admin' || req.user.role === 'superadmin');
        if (isSuperAdmin) {
          return res.json([]);
        }
        return res.status(403).json({ error: 'No restaurant tenant mapped to this account.' });
      }
      const userAgent = req.headers['user-agent'] || 'unknown';
      
      const filters = {
        category_id: req.query.category_id,
        search: req.query.search,
        is_available: req.query.is_available,
        is_veg: req.query.is_veg,
        limit: req.query.limit,
        offset: req.query.offset
      };
      
      const items = await MenuRepository.getAll(restaurantId, filters);
      const enhanced = (items || []).map(item => {
        const isWeight = item.is_weight_based === 1 || item.is_weight_based === true || item.is_weight_based === '1';
        return {
          ...item,
          is_weight_based: isWeight ? 1 : 0,
          item_type: displayItemType(item, isWeight),
          itemType: displayItemType(item, isWeight),
          unit: item.unit || (isWeight ? 'kg' : 'pcs'),
          base_unit: item.base_unit || item.unit || (isWeight ? 'kg' : 'pcs')
        };
      });
      console.log(`[GET /api/menu] Success — Returned ${enhanced.length} item(s) for restaurant_id ${restaurantId}`);
      return res.json(enhanced);
    } catch (err) {
      console.error('[GET /api/menu Error]', err);
      return res.status(500).json({ error: 'Failed to fetch menu items.' });
    }
  }

  static async getById(req, res) {
    try {
      const restaurantId = req.user.restaurant_id;
      const item = await MenuRepository.getById(req.params.id, restaurantId);
      if (!item) {
        return res.status(404).json({ error: 'Menu item not found.' });
      }
      const isWeight = item.is_weight_based === 1 || item.is_weight_based === true || item.is_weight_based === '1';
      return res.json({
        ...item,
        is_weight_based: isWeight ? 1 : 0,
        item_type: displayItemType(item, isWeight),
        itemType: displayItemType(item, isWeight),
        unit: item.unit || (isWeight ? 'kg' : 'pcs'),
        base_unit: item.base_unit || item.unit || (isWeight ? 'kg' : 'pcs')
      });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to fetch menu item.' });
    }
  }

  static async create(req, res) {
    try {
      const restaurantId = req.user.restaurant_id;
      
      // Extract file path if file uploaded
      let image_url = null;
      if (req.file) {
        image_url = `/uploads/${req.file.filename}`;
      } else if (req.body.image_url) {
        image_url = req.body.image_url;
      }

      const parseWeightBased = (body, defaultVal = 0) => {
        if (!body) return defaultVal;
        // 1. Explicit item_type / itemType string from UI / API
        const it = body.item_type || body.itemType || body.unitType || body.unit_type;
        if (it !== undefined && it !== null && it !== '') {
          const s = String(it).toUpperCase().trim();
          if (s === 'WEIGHT' || s === 'KG' || s === 'GRAM' || s === '1' || s === 'TRUE') return 1;
          if (s === 'PCS' || s === 'COUNT' || s === 'PIECE' || s === 'PIECES' || s === '0' || s === 'FALSE') return 0;
        }
        // 2. is_weight_based boolean/number/string
        if (body.is_weight_based !== undefined && body.is_weight_based !== null && body.is_weight_based !== '') {
          const v = body.is_weight_based;
          if (v === 1 || v === '1' || v === true || v === 'true' || v === 'WEIGHT' || v === 'weight') return 1;
          if (v === 0 || v === '0' || v === false || v === 'false' || v === 'PCS' || v === 'pcs' || v === 'COUNT' || v === 'count') return 0;
        }
        // 3. Check unit string
        const u = String(body.base_unit || body.unit || '').toLowerCase().trim();
        if (['kg', 'gram', 'gm', 'g', 'litre', 'ltr', 'ml'].includes(u)) return 1;
        if (['pcs', 'box', 'pack', 'bottle', 'piece', 'pieces', 'count'].includes(u)) return 0;
        return defaultVal;
      };

      const posUnitType = resolvePosUnitType(req.body);
      const isWeight = posUnitType ? (posUnitType === 'WEIGHT' ? 1 : 0) : parseWeightBased(req.body, 0);
      const unitVal = req.body.base_unit || req.body.unit || (isWeight === 1 ? 'kg' : 'pcs');

      const rawCatId = req.body.category_id;
      const parsedCatId = rawCatId !== null && rawCatId !== undefined && rawCatId !== '' && !isNaN(parseInt(rawCatId)) ? parseInt(rawCatId) : null;

      const itemData = {
        category_id: parsedCatId,
        name: req.body.name,
        sku: req.body.sku,
        barcode: req.body.barcode && String(req.body.barcode).trim() ? String(req.body.barcode).trim() : null,
        pos_unit_type: posUnitType || (isWeight === 1 ? 'WEIGHT' : 'PCS'),
        is_serial_tracked: posUnitType === 'SERIAL' ? 1 : 0,
        description: req.body.description,
        price: parseFloat(req.body.price),
        wholesale_price: req.body.wholesale_price !== undefined && req.body.wholesale_price !== '' && req.body.wholesale_price !== null ? parseFloat(req.body.wholesale_price) : null,
        purchase_price: parseFloat(req.body.purchase_price || 0),
        is_weight_based: isWeight,
        base_unit: unitVal,
        min_sale_qty: parseFloat(req.body.min_sale_qty || 0.001),
        max_sale_qty: parseFloat(req.body.max_sale_qty || 1000.000),
        sub_category: req.body.sub_category || null,
        unit: unitVal,
        current_stock: parseFloat(req.body.current_stock || req.body.stock_quantity || req.body.opening_stock || 100),
        low_stock_threshold: parseFloat(req.body.low_stock_threshold || req.body.min_stock || 10),
        track_inventory: parseInt(req.body.track_inventory !== undefined ? req.body.track_inventory : (req.body.is_trackable !== undefined ? req.body.is_trackable : 1)),
        gst_rate: parseFloat(req.body.gst_rate || 5),
        prep_time_minutes: parseInt(req.body.prep_time_minutes || 10),
        is_veg: parseInt(req.body.is_veg !== undefined ? req.body.is_veg : 1),
        spicy_level: parseInt(req.body.spicy_level || 0),
        is_available: parseInt(req.body.is_available !== undefined ? req.body.is_available : 1),
        image_url,
        barcode_image_url: (req.body.barcode_image_url && String(req.body.barcode_image_url).length <= 500) ? req.body.barcode_image_url : null,
        seq: parseInt(req.body.seq || 0),
        kitchen_category: req.body.kitchen_category || 'Main Kitchen',
        printer_id: req.body.printer_id ? parseInt(req.body.printer_id) : null,
        goods_or_service: req.body.goods_or_service || req.body.item_nature || 'Goods',
        item_code: req.body.item_code || null,
        hsn_code: req.body.hsn_code || req.body.hsn || null,
        purchase_unit: req.body.purchase_unit || 'pcs',
        sales_unit: req.body.sales_unit || 'pcs',
        brand: req.body.brand || null,
        item_group: req.body.item_group || req.body.group || null,
        tags: req.body.tags || null,
        mrp: req.body.mrp !== undefined && req.body.mrp !== '' ? parseFloat(req.body.mrp) : 0.00,
        igst_rate: req.body.igst_rate !== undefined && req.body.igst_rate !== '' ? parseFloat(req.body.igst_rate) : parseFloat(req.body.gst_rate || 5),
        discount_type: req.body.discount_type || 'percentage',
        discount_value: req.body.discount_value !== undefined && req.body.discount_value !== '' ? parseFloat(req.body.discount_value) : 0.00,
        is_trackable: req.body.is_trackable !== undefined ? (req.body.is_trackable === '0' || req.body.is_trackable === 0 || req.body.is_trackable === false || req.body.is_trackable === 'false' ? 0 : 1) : 1,
        opening_stock: req.body.opening_stock !== undefined && req.body.opening_stock !== '' ? parseFloat(req.body.opening_stock) : 0.000,
        cost_price: req.body.cost_price !== undefined && req.body.cost_price !== '' ? parseFloat(req.body.cost_price) : 0.00,
        stock_start_date: req.body.stock_start_date ? String(req.body.stock_start_date).split('T')[0] : null,
        at_par_stock: req.body.at_par_stock !== undefined && req.body.at_par_stock !== '' ? parseFloat(req.body.at_par_stock) : 0.000,
        min_stock: req.body.min_stock !== undefined && req.body.min_stock !== '' ? parseFloat(req.body.min_stock) : (req.body.low_stock_threshold ? parseFloat(req.body.low_stock_threshold) : 0.000),
        linked_sales_account: req.body.linked_sales_account || 'Sales',
        linked_purchase_account: req.body.linked_purchase_account || 'Purchase',
        open_qty_popup: (req.body.open_qty_popup === '1' || req.body.open_qty_popup === 1 || req.body.open_qty_popup === true || req.body.open_qty_popup === 'true' || req.body.openQuantityPopup === true || req.body.openQuantityPopup === '1' || req.body.open_quantity_popup === true || req.body.open_quantity_popup === '1') ? 1 : 0,
        open_price_popup: (req.body.open_price_popup === '1' || req.body.open_price_popup === 1 || req.body.open_price_popup === true || req.body.open_price_popup === 'true' || req.body.openPricePopup === true || req.body.openPricePopup === '1' || req.body.open_price_popup === true || req.body.open_price_popup === '1') ? 1 : 0,
        not_for_sale: (req.body.not_for_sale === '1' || req.body.not_for_sale === 1 || req.body.not_for_sale === true || req.body.not_for_sale === 'true' || req.body.notForSale === true || req.body.notForSale === '1') ? 1 : 0
      };

      if (!itemData.category_id || !itemData.name || isNaN(itemData.price)) {
        return res.status(400).json({ error: 'Category ID, Item Name, and valid Price are required.' });
      }

      console.log(`[CREATE MENU ITEM] "${itemData.name}" -> is_weight_based: ${itemData.is_weight_based} (${itemData.is_weight_based === 1 ? 'WEIGHT' : 'PCS'}), unit: "${itemData.unit}"`);

      if (!itemData.barcode) {
        itemData.barcode = await ItemStockSync.generateUniqueBarcode();
      }

      const itemId = await MenuRepository.create(restaurantId, itemData);
      await ItemStockSync.syncOpeningStock(restaurantId, itemId, 0, itemData.opening_stock, {
        costPrice: itemData.cost_price,
        startDate: itemData.stock_start_date,
        user: req.user
      });
      await SuperAdminRepository.addAuditLog(restaurantId, req.user.id, 'MENU_CREATE', `Created menu item: ${itemData.name} (ID: ${itemId})`, req.ip);
      rtNotify.menuUpdated(restaurantId, { action: 'create', itemId, name: itemData.name });

      return res.status(201).json({ message: 'Menu item created successfully.', id: itemId });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to create menu item.' });
    }
  }

  static async update(req, res) {
    try {
      const restaurantId = req.user.restaurant_id;
      const itemId = req.params.id;

      // Check if item exists
      const existingItem = await MenuRepository.getById(itemId, restaurantId);
      if (!existingItem) {
        return res.status(404).json({ error: 'Menu item not found or unauthorized.' });
      }

      let image_url = existingItem.image_url;
      if (req.file) {
        image_url = `/uploads/${req.file.filename}`;
      } else if (req.body.image_url !== undefined) {
        image_url = req.body.image_url;
      }

      const parseWeightBased = (body, defaultVal = 0) => {
        if (!body) return defaultVal;
        // 1. Explicit item_type / itemType string from UI / API
        const it = body.item_type || body.itemType || body.unitType || body.unit_type;
        if (it !== undefined && it !== null && it !== '') {
          const s = String(it).toUpperCase().trim();
          if (s === 'WEIGHT' || s === 'KG' || s === 'GRAM' || s === '1' || s === 'TRUE') return 1;
          if (s === 'PCS' || s === 'COUNT' || s === 'PIECE' || s === 'PIECES' || s === '0' || s === 'FALSE') return 0;
        }
        // 2. is_weight_based boolean/number/string
        if (body.is_weight_based !== undefined && body.is_weight_based !== null && body.is_weight_based !== '') {
          const v = body.is_weight_based;
          if (v === 1 || v === '1' || v === true || v === 'true' || v === 'WEIGHT' || v === 'weight') return 1;
          if (v === 0 || v === '0' || v === false || v === 'false' || v === 'PCS' || v === 'pcs' || v === 'COUNT' || v === 'count') return 0;
        }
        // 3. Check unit string
        const u = String(body.base_unit || body.unit || '').toLowerCase().trim();
        if (['kg', 'gram', 'gm', 'g', 'litre', 'ltr', 'ml'].includes(u)) return 1;
        if (['pcs', 'box', 'pack', 'bottle', 'piece', 'pieces', 'count'].includes(u)) return 0;
        return defaultVal;
      };

      const posUnitType = resolvePosUnitType(req.body);
      const isWeight = posUnitType ? (posUnitType === 'WEIGHT' ? 1 : 0) : parseWeightBased(req.body, existingItem.is_weight_based || 0);
      const unitVal = req.body.base_unit || req.body.unit || (isWeight === 1 ? 'kg' : 'pcs');

      const rawCatId = req.body.category_id !== undefined ? req.body.category_id : existingItem.category_id;
      const parsedCatId = rawCatId !== null && rawCatId !== undefined && rawCatId !== '' && !isNaN(parseInt(rawCatId)) ? parseInt(rawCatId) : null;

      const itemData = {
        category_id: parsedCatId,
        name: req.body.name || existingItem.name,
        sku: req.body.sku !== undefined ? req.body.sku : existingItem.sku,
        barcode: req.body.barcode !== undefined ? req.body.barcode : existingItem.barcode,
        pos_unit_type: posUnitType || undefined,
        is_serial_tracked: posUnitType ? (posUnitType === 'SERIAL' ? 1 : 0) : undefined,
        description: req.body.description !== undefined ? req.body.description : existingItem.description,
        price: parseFloat(req.body.price !== undefined ? req.body.price : existingItem.price),
        wholesale_price: req.body.wholesale_price !== undefined ? (req.body.wholesale_price !== '' && req.body.wholesale_price !== null ? parseFloat(req.body.wholesale_price) : null) : (existingItem.wholesale_price !== undefined ? existingItem.wholesale_price : null),
        purchase_price: parseFloat(req.body.purchase_price !== undefined ? req.body.purchase_price : existingItem.purchase_price || 0),
        is_weight_based: isWeight,
        base_unit: unitVal,
        min_sale_qty: parseFloat(req.body.min_sale_qty !== undefined ? req.body.min_sale_qty : existingItem.min_sale_qty || 0.001),
        max_sale_qty: parseFloat(req.body.max_sale_qty !== undefined ? req.body.max_sale_qty : existingItem.max_sale_qty || 1000.000),
        sub_category: req.body.sub_category !== undefined ? req.body.sub_category : existingItem.sub_category,
        unit: unitVal,
        current_stock: parseFloat(req.body.current_stock !== undefined ? req.body.current_stock : existingItem.current_stock || 100),
        low_stock_threshold: parseFloat(req.body.low_stock_threshold !== undefined ? req.body.low_stock_threshold : existingItem.low_stock_threshold || 10),
        track_inventory: parseInt(req.body.track_inventory !== undefined ? req.body.track_inventory : existingItem.track_inventory || 1),
        gst_rate: parseFloat(req.body.gst_rate !== undefined ? req.body.gst_rate : existingItem.gst_rate),
        prep_time_minutes: parseInt(req.body.prep_time_minutes !== undefined ? req.body.prep_time_minutes : existingItem.prep_time_minutes),
        is_veg: parseInt(req.body.is_veg !== undefined ? req.body.is_veg : existingItem.is_veg),
        spicy_level: parseInt(req.body.spicy_level !== undefined ? req.body.spicy_level : existingItem.spicy_level),
        is_available: parseInt(req.body.is_available !== undefined ? req.body.is_available : existingItem.is_available),
        image_url,
        barcode_image_url: (req.body.barcode_image_url !== undefined && req.body.barcode_image_url !== null) ? (String(req.body.barcode_image_url).length <= 500 ? req.body.barcode_image_url : existingItem.barcode_image_url) : existingItem.barcode_image_url,
        seq: parseInt(req.body.seq !== undefined ? req.body.seq : existingItem.seq),
        kitchen_category: req.body.kitchen_category || existingItem.kitchen_category,
        printer_id: req.body.printer_id !== undefined ? (req.body.printer_id ? parseInt(req.body.printer_id) : null) : existingItem.printer_id,
        goods_or_service: req.body.goods_or_service !== undefined ? req.body.goods_or_service : existingItem.goods_or_service,
        item_code: req.body.item_code !== undefined ? req.body.item_code : existingItem.item_code,
        hsn_code: req.body.hsn_code !== undefined ? req.body.hsn_code : existingItem.hsn_code,
        purchase_unit: req.body.purchase_unit !== undefined ? req.body.purchase_unit : existingItem.purchase_unit,
        sales_unit: req.body.sales_unit !== undefined ? req.body.sales_unit : existingItem.sales_unit,
        brand: req.body.brand !== undefined ? req.body.brand : existingItem.brand,
        item_group: req.body.item_group !== undefined ? req.body.item_group : existingItem.item_group,
        tags: req.body.tags !== undefined ? req.body.tags : existingItem.tags,
        mrp: req.body.mrp !== undefined ? parseFloat(req.body.mrp) : existingItem.mrp,
        igst_rate: req.body.igst_rate !== undefined ? parseFloat(req.body.igst_rate) : existingItem.igst_rate,
        discount_type: req.body.discount_type !== undefined ? req.body.discount_type : existingItem.discount_type,
        discount_value: req.body.discount_value !== undefined ? parseFloat(req.body.discount_value) : existingItem.discount_value,
        is_trackable: req.body.is_trackable !== undefined ? (req.body.is_trackable === '0' || req.body.is_trackable === 0 || req.body.is_trackable === false || req.body.is_trackable === 'false' ? 0 : 1) : existingItem.is_trackable,
        opening_stock: req.body.opening_stock !== undefined ? parseFloat(req.body.opening_stock) : existingItem.opening_stock,
        cost_price: req.body.cost_price !== undefined ? parseFloat(req.body.cost_price) : existingItem.cost_price,
        stock_start_date: req.body.stock_start_date !== undefined ? (req.body.stock_start_date ? String(req.body.stock_start_date).split('T')[0] : null) : (existingItem.stock_start_date ? String(existingItem.stock_start_date).split('T')[0] : null),
        at_par_stock: req.body.at_par_stock !== undefined ? parseFloat(req.body.at_par_stock) : existingItem.at_par_stock,
        min_stock: req.body.min_stock !== undefined ? parseFloat(req.body.min_stock) : existingItem.min_stock,
        linked_sales_account: req.body.linked_sales_account !== undefined ? req.body.linked_sales_account : existingItem.linked_sales_account,
        linked_purchase_account: req.body.linked_purchase_account !== undefined ? req.body.linked_purchase_account : existingItem.linked_purchase_account,
        open_qty_popup: (req.body.open_qty_popup !== undefined || req.body.openQuantityPopup !== undefined || req.body.open_quantity_popup !== undefined)
          ? ((req.body.open_qty_popup === '1' || req.body.open_qty_popup === 1 || req.body.open_qty_popup === true || req.body.open_qty_popup === 'true' || req.body.openQuantityPopup === true || req.body.openQuantityPopup === '1' || req.body.open_quantity_popup === true || req.body.open_quantity_popup === '1') ? 1 : 0)
          : (existingItem.open_qty_popup !== undefined && existingItem.open_qty_popup !== null ? existingItem.open_qty_popup : 0),
        open_price_popup: (req.body.open_price_popup !== undefined || req.body.openPricePopup !== undefined || req.body.open_price_popup !== undefined)
          ? ((req.body.open_price_popup === '1' || req.body.open_price_popup === 1 || req.body.open_price_popup === true || req.body.open_price_popup === 'true' || req.body.openPricePopup === true || req.body.openPricePopup === '1' || req.body.open_price_popup === true || req.body.open_price_popup === '1') ? 1 : 0)
          : (existingItem.open_price_popup !== undefined && existingItem.open_price_popup !== null ? existingItem.open_price_popup : 0),
        not_for_sale: (req.body.not_for_sale !== undefined || req.body.notForSale !== undefined)
          ? ((req.body.not_for_sale === '1' || req.body.not_for_sale === 1 || req.body.not_for_sale === true || req.body.not_for_sale === 'true' || req.body.notForSale === true || req.body.notForSale === '1') ? 1 : 0)
          : (existingItem.not_for_sale !== undefined && existingItem.not_for_sale !== null ? existingItem.not_for_sale : 0)
      };

      console.log(`[UPDATE MENU ITEM #${itemId}] "${itemData.name}" -> is_weight_based: ${itemData.is_weight_based} (${itemData.is_weight_based === 1 ? 'WEIGHT' : 'PCS'}), unit: "${itemData.unit}"`);

      if (typeof itemData.barcode === 'string') itemData.barcode = itemData.barcode.trim();
      if (!itemData.barcode) {
        itemData.barcode = await ItemStockSync.generateUniqueBarcode();
      }

      const success = await MenuRepository.update(itemId, restaurantId, itemData);
      if (success && req.body.opening_stock !== undefined && req.body.opening_stock !== '') {
        await ItemStockSync.syncOpeningStock(restaurantId, itemId, existingItem.opening_stock, itemData.opening_stock, {
          costPrice: itemData.cost_price,
          startDate: itemData.stock_start_date,
          user: req.user
        });
      }
      if (!success) {
        return res.status(500).json({ error: 'Failed to update menu item.' });
      }

      await SuperAdminRepository.addAuditLog(restaurantId, req.user.id, 'MENU_UPDATE', `Updated menu item: ${itemData.name} (ID: ${itemId})`, req.ip);
      rtNotify.menuUpdated(restaurantId, { action: 'update', itemId, name: itemData.name });
      return res.json({ message: 'Menu item updated successfully.' });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to update menu item.' });
    }
  }

  static async delete(req, res) {
    try {
      const restaurantId = req.user.restaurant_id;
      const itemId = req.params.id;

      const success = await MenuRepository.delete(itemId, restaurantId);
      if (!success) {
        return res.status(404).json({ error: 'Menu item not found or unauthorized.' });
      }

      await SuperAdminRepository.addAuditLog(restaurantId, req.user.id, 'MENU_DELETE', `Deleted menu item (ID: ${itemId})`, req.ip);
      rtNotify.menuUpdated(restaurantId, { action: 'delete', itemId });
      return res.json({ message: 'Menu item deleted successfully.' });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to delete menu item.' });
    }
  }

  static async reorder(req, res) {
    const { sequences } = req.body;
    if (!Array.isArray(sequences)) {
      return res.status(400).json({ error: 'Sequences array is required.' });
    }

    try {
      const restaurantId = req.user.restaurant_id;
      await MenuRepository.updateSequence(restaurantId, sequences);
      await SuperAdminRepository.addAuditLog(restaurantId, req.user.id, 'MENU_REORDER', `Reordered menu items`, req.ip);
      rtNotify.menuUpdated(restaurantId, { action: 'reorder' });
      return res.json({ message: 'Menu items sequence updated successfully.' });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to reorder menu items.' });
    }
  }

  /**
   * PATCH /api/menu/:id/barcode-image
   * Store a captured barcode image (data URL) against an existing menu item.
   * Called when a user scans a barcode from the Add/Edit Item form.
   */
  static async updateBarcodeImage(req, res) {
    try {
      const restaurantId = req.user.restaurant_id;
      const itemId = req.params.id;
      const { barcode_image_url } = req.body;

      if (!barcode_image_url) {
        return res.status(400).json({ error: 'barcode_image_url is required.' });
      }

      const existingItem = await MenuRepository.getById(itemId, restaurantId);
      if (!existingItem) {
        return res.status(404).json({ error: 'Menu item not found.' });
      }

      const pool = require('../config/db');
      await pool.execute(
        'UPDATE menu_items SET barcode_image_url = ? WHERE id = ? AND restaurant_id = ?',
        [barcode_image_url, itemId, restaurantId]
      );

      await SuperAdminRepository.addAuditLog(restaurantId, req.user.id, 'MENU_BARCODE_IMAGE', `Updated barcode image for item: ${existingItem.name} (ID: ${itemId})`, req.ip);
      return res.json({ message: 'Barcode image updated successfully.', barcode_image_url });
    } catch (err) {
      console.error('[updateBarcodeImage Error]', err);
      return res.status(500).json({ error: 'Failed to update barcode image.' });
    }
  }


  /**
   * Bulk Delete Menu Items for a specific Tenant
   * Chunks large operations into batches of 200 to ensure fast execution and zero lockups.
   */
  static async bulkDelete(req, res) {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'Please select menu items to delete.' });
    }
    if (ids.length > 20) {
      return res.status(400).json({ error: 'Maximum 20 menu items can be deleted at a time.' });
    }

    try {
      const restaurantId = req.user.restaurant_id;
      const CHUNK_SIZE = 200;
      let totalDeleted = 0;

      for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        const chunk = ids.slice(i, i + CHUNK_SIZE);
        const deletedCount = await MenuRepository.bulkDelete(chunk, restaurantId);
        totalDeleted += deletedCount;
      }

      await SuperAdminRepository.addAuditLog(
        restaurantId,
        req.user.id,
        'MENU_BULK_DELETE',
        `Bulk deleted ${totalDeleted} menu items`,
        req.ip
      );

      return res.json({
        message: `Successfully deleted ${totalDeleted} menu items.`,
        deletedCount: totalDeleted
      });
    } catch (err) {
      console.error('[Bulk Delete Error]', err);
      return res.status(500).json({ error: 'Failed to delete selected menu items.' });
    }
  }

  /**
   * Bulk Update Availability Status for Menu Items
   */
  static async bulkUpdateStatus(req, res) {
    const { ids, is_available } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'Please select menu items to update.' });
    }
    if (ids.length > 20) {
      return res.status(400).json({ error: 'Maximum 20 menu items can be updated at a time.' });
    }

    try {
      const restaurantId = req.user.restaurant_id;
      const CHUNK_SIZE = 200;
      let totalUpdated = 0;

      for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        const chunk = ids.slice(i, i + CHUNK_SIZE);
        const updatedCount = await MenuRepository.bulkUpdateStatus(chunk, restaurantId, Boolean(is_available));
        totalUpdated += updatedCount;
      }

      await SuperAdminRepository.addAuditLog(
        restaurantId,
        req.user.id,
        'MENU_BULK_STATUS',
        `Bulk updated availability for ${totalUpdated} menu items`,
        req.ip
      );

      return res.json({
        message: `Successfully updated ${totalUpdated} menu items.`,
        updatedCount: totalUpdated
      });
    } catch (err) {
      console.error('[Bulk Status Error]', err);
      return res.status(500).json({ error: 'Failed to update selected menu items.' });
    }
  }

  /**
   * Download sample Excel template for bulk menu import
   */
  static async downloadSampleTemplate(req, res) {
    try {
      const ExcelJS = require('exceljs');
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Menu Import Template');

      sheet.columns = [
        { header: 'Category Name *', key: 'category_name', width: 22 },
        { header: 'Item Name *', key: 'item_name', width: 30 },
        { header: 'Price (Rs.) *', key: 'price', width: 16 },
        { header: 'GST Rate (%)', key: 'gst_rate', width: 15 },
        { header: 'Serving Unit *', key: 'serving_unit', width: 18 },
        { header: 'Veg / Non-Veg', key: 'is_veg', width: 16 },
        { header: 'Spicy Level (0-3)', key: 'spicy_level', width: 18 },
        { header: 'Description', key: 'description', width: 35 },
        { header: 'SKU Code', key: 'sku', width: 15 },
        { header: 'Is Available', key: 'is_available', width: 15 }
      ];

      // Format Header Row
      const headerRow = sheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFF' } };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: '1E293B' }
      };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center' };

      // Add Sample Rows
      sheet.addRow({ category_name: 'Grains & Pulses', item_name: 'Basmati Rice (Premium)', price: 110, gst_rate: 5, serving_unit: 'Kg', is_veg: 'Veg', spicy_level: 0, description: 'Long grain aged basmati rice', sku: 'RICE-01', is_available: 'Yes' });
      sheet.addRow({ category_name: 'Dairy & Beverages', item_name: 'Fresh Cow Milk (1L)', price: 65, gst_rate: 5, serving_unit: 'Litre', is_veg: 'Veg', spicy_level: 0, description: 'Pasteurized fresh cow milk', sku: 'MILK-01', is_available: 'Yes' });
      sheet.addRow({ category_name: 'Snacks & Household', item_name: 'Dark Chocolate Bar', price: 90, gst_rate: 5, serving_unit: 'Pcs', is_veg: 'Veg', spicy_level: 0, description: 'Rich cocoa dark chocolate bar', sku: 'CHOC-01', is_available: 'Yes' });
      sheet.addRow({ category_name: 'Fruits & Vegetables', item_name: 'Fresh Red Apples', price: 180, gst_rate: 5, serving_unit: 'Kg', is_veg: 'Veg', spicy_level: 0, description: 'Crisp Shimla red apples', sku: 'APPL-01', is_available: 'Yes' });

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename=menu_import_sample_template.xlsx');

      const buffer = await workbook.xlsx.writeBuffer();
      return res.send(buffer);
    } catch (err) {
      console.error('[Menu Import Template Error]', err);
      return res.status(500).json({ error: 'Failed to generate sample template.' });
    }
  }

  /**
   * Import Menu & Categories from Excel file (.xlsx / .csv)
   */
  static async importExcel(req, res) {
    if (!req.file) {
      return res.status(400).json({ error: 'Please upload an Excel (.xlsx, .xls, .csv) file.' });
    }

    try {
      const restaurantId = req.user.restaurant_id;
      const ExcelJS = require('exceljs');
      const fs = require('fs');
      const CategoryRepository = require('../repositories/category_repository');
      const workbook = new ExcelJS.Workbook();

      if (req.file.originalname.endsWith('.csv')) {
        await workbook.csv.readFile(req.file.path);
      } else {
        await workbook.xlsx.readFile(req.file.path);
      }

      const worksheet = workbook.getWorksheet(1);
      if (!worksheet) {
        return res.status(400).json({ error: 'Excel sheet is empty or unreadable.' });
      }

      const ALLOWED_SERVING_UNITS = ['Kg', 'Pcs', 'Gram', 'Litre', 'Ml', 'Box', 'Pack', 'Bottle'];
      const normalizeServingUnit = (unitRaw) => {
        if (!unitRaw) return { valid: true, unit: 'Pcs' };
        const cleaned = String(unitRaw).trim();
        const lower = cleaned.toLowerCase();

        if (lower === 'kg' || lower === 'kilos' || lower === 'kilogram' || lower === 'kilograms') return { valid: true, unit: 'Kg' };
        if (lower === 'pcs' || lower === 'pc' || lower === 'piece' || lower === 'pieces') return { valid: true, unit: 'Pcs' };
        if (lower === 'gram' || lower === 'grams' || lower === 'g' || lower === 'gm') return { valid: true, unit: 'Gram' };
        if (lower === 'litre' || lower === 'litres' || lower === 'liter' || lower === 'liters' || lower === 'l') return { valid: true, unit: 'Litre' };
        if (lower === 'ml' || lower === 'milliliter' || lower === 'milliliters') return { valid: true, unit: 'Ml' };
        if (lower === 'box' || lower === 'boxes') return { valid: true, unit: 'Box' };
        if (lower === 'pack' || lower === 'packs' || lower === 'packet' || lower === 'packets') return { valid: true, unit: 'Pack' };
        if (lower === 'bottle' || lower === 'bottles') return { valid: true, unit: 'Bottle' };

        const match = ALLOWED_SERVING_UNITS.find(u => u.toLowerCase() === lower);
        if (match) return { valid: true, unit: match };

        return { valid: false, unit: cleaned };
      };

      // 1. Load existing categories
      const existingCategories = await CategoryRepository.getAll(restaurantId);
      const categoryMap = new Map();
      existingCategories.forEach(c => categoryMap.set(c.name.toLowerCase().trim(), c.id));

      // Helper to generate unique composite item key for duplicate matching:
      // - Same Name + Different SKU => different keys => imported as separate items
      // - Same Name + Same SKU => same key => treated as existing item without creating duplicates
      const getBulkItemKey = (catId, name, sku) => {
        const normCat = catId !== undefined && catId !== null ? String(catId).trim() : '';
        const normName = String(name || '').toLowerCase().trim();
        const normSku = String(sku || '').toLowerCase().trim();
        return `${normCat}__${normName}__${normSku}`;
      };

      // 2. Load existing items mapped by (Category + Name + SKU)
      const existingItems = await MenuRepository.getAll(restaurantId, {});
      const itemMap = new Map();
      existingItems.forEach(i => {
        itemMap.set(getBulkItemKey(i.category_id, i.name, i.sku), i.id);
      });

      let added = 0;
      let updated = 0;
      let skipped = 0;
      let categoriesCreated = 0;
      const errors = [];

      let rowCount = 0;
      worksheet.eachRow((row, rNum) => {
        if (rNum === 1) return; // Skip header row
        rowCount++;

        const getVal = (colIndex) => {
          const val = row.getCell(colIndex).value;
          if (val && typeof val === 'object' && val.text) return String(val.text).trim();
          return String(val || '').trim();
        };

        const catNameRaw = getVal(1);
        const itemNameRaw = getVal(2);
        const priceRaw = row.getCell(3).value;

        if (!catNameRaw || !itemNameRaw || priceRaw === null || priceRaw === undefined) {
          skipped++;
          return;
        }

        const price = parseFloat(priceRaw);
        if (isNaN(price) || price < 0) {
          errors.push(`Row ${rNum}: Invalid price '${priceRaw}' for item '${itemNameRaw}'.`);
          skipped++;
          return;
        }

        const gstRate = parseFloat(row.getCell(4).value || 5);
        const servingUnitRaw = getVal(5);
        const unitNorm = normalizeServingUnit(servingUnitRaw);
        if (!unitNorm.valid) {
          errors.push(`Row ${rNum}: Invalid Serving Unit '${servingUnitRaw}' for item '${itemNameRaw}'. Allowed values: Kg, Pcs, Gram, Litre, Ml, Box, Pack, Bottle.`);
          skipped++;
          return;
        }

        const servingUnit = unitNorm.unit;
        const isWeightBased = (servingUnit === 'Kg' || servingUnit === 'Gram' || servingUnit === 'Litre' || servingUnit === 'Ml') ? 1 : 0;
        const vegRaw = getVal(6).toLowerCase();
        const isVeg = (vegRaw.includes('non') || vegRaw === '0') ? 0 : 1;
        const spicyLevel = parseInt(row.getCell(7).value || 0);
        const description = getVal(8);
        const sku = getVal(9);
        const availRaw = getVal(10).toLowerCase();
        const isAvailable = (availRaw === 'no' || availRaw === '0') ? 0 : 1;

        // Collect rows for sequential processing
        row._processedData = {
          catNameRaw,
          itemNameRaw,
          price,
          gstRate: isNaN(gstRate) ? 5 : gstRate,
          servingUnit,
          isWeightBased,
          isVeg,
          spicyLevel: isNaN(spicyLevel) ? 0 : spicyLevel,
          description,
          sku,
          isAvailable
        };
      });

      // Synchronous row application loop
      for (let rNum = 2; rNum <= worksheet.rowCount; rNum++) {
        const row = worksheet.getRow(rNum);
        if (!row._processedData) continue;
        const data = row._processedData;

        // Resolve Category ID
        let categoryId = categoryMap.get(data.catNameRaw.toLowerCase());
        if (!categoryId) {
          try {
            categoryId = await CategoryRepository.create(restaurantId, {
              name: data.catNameRaw,
              description: 'Auto-created during menu import',
              seq: categoryMap.size + 1
            });
            categoryMap.set(data.catNameRaw.toLowerCase(), categoryId);
            categoriesCreated++;
          } catch (cErr) {
            errors.push(`Row ${rNum}: Failed to create category '${data.catNameRaw}'.`);
            skipped++;
            continue;
          }
        }

        const skuClean = data.sku ? String(data.sku).trim().slice(0, 50) : '';
        const itemKey = getBulkItemKey(categoryId, data.itemNameRaw, skuClean);
        const existingItemId = itemMap.get(itemKey);

        const itemData = {
          category_id: categoryId,
          name: data.itemNameRaw,
          price: data.price,
          gst_rate: data.gstRate,
          base_unit: data.servingUnit || 'Pcs',
          unit: data.servingUnit || 'Pcs',
          is_weight_based: data.isWeightBased || 0,
          is_veg: data.isVeg,
          spicy_level: data.spicyLevel,
          description: data.description,
          sku: skuClean || null,
          is_available: data.isAvailable
        };

        if (existingItemId) {
          await MenuRepository.update(existingItemId, restaurantId, itemData);
          updated++;
        } else {
          const newItemId = await MenuRepository.create(restaurantId, itemData);
          itemMap.set(itemKey, newItemId);
          added++;
        }
      }

      // Cleanup uploaded temp file
      try { fs.unlinkSync(req.file.path); } catch (e) {}

      await SuperAdminRepository.addAuditLog(restaurantId, req.user.id, 'MENU_EXCEL_IMPORT', `Imported menu from Excel: Added ${added}, Updated ${updated}, Categories Created ${categoriesCreated}`, req.ip);

      return res.json({
        success: true,
        summary: {
          totalRows: rowCount,
          added,
          updated,
          categoriesCreated,
          skipped,
          errors
        }
      });
    } catch (err) {
      console.error('[Menu Excel Import Error]', err);
      return res.status(500).json({ error: 'Failed to process Excel import file.' });
    }
  }

  /**
   * Import Menu from Image or Document using AI / OCR
   */
  static async importAiOcr(req, res) {
    if (!req.file) {
      return res.status(400).json({ error: 'Please upload a menu image or document file.' });
    }

    const fs = require('fs');
    try {
      const { processMenuFileForAIImport } = require('../utils/menu_ai_ocr_helper');
      const items = await processMenuFileForAIImport(req.file.path, req.file.mimetype || '');

      // Cleanup uploaded temp file
      try { if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path); } catch (e) {}

      return res.json({
        success: true,
        extractedItems: items
      });
    } catch (err) {
      console.error('[AI Menu OCR Import Error]', err);
      try { if (req.file && req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path); } catch (e) {}
      return res.status(500).json({ error: err.message || 'Failed to extract menu data from image.' });
    }
  }

  /**
   * Bulk Save Confirmed Menu Items
   */
  static async bulkSaveItems(req, res) {
    const { items } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Items list is required.' });
    }

    try {
      const restaurantId = req.user.restaurant_id || req.user.restaurantId;
      if (!restaurantId) {
        return res.status(400).json({ error: 'Restaurant ID missing from user session.' });
      }

      const CategoryRepository = require('../repositories/category_repository');

      const existingCategories = await CategoryRepository.getAll(restaurantId);
      const categoryMap = new Map();
      existingCategories.forEach(c => categoryMap.set(c.name.toLowerCase().trim(), c.id));

      // Helper to generate unique composite item key for duplicate matching:
      // - Same Name + Different SKU => different keys => imported as separate items
      // - Same Name + Same SKU => same key => treated as existing item without creating duplicates
      const getBulkItemKey = (catId, name, sku) => {
        const normCat = catId !== undefined && catId !== null ? String(catId).trim() : '';
        const normName = String(name || '').toLowerCase().trim();
        const normSku = String(sku || '').toLowerCase().trim();
        return `${normCat}__${normName}__${normSku}`;
      };

      const existingItems = await MenuRepository.getAll(restaurantId, {});
      const itemMap = new Map();
      existingItems.forEach(i => {
        itemMap.set(getBulkItemKey(i.category_id, i.name, i.sku), i.id);
      });

      let added = 0;
      let updated = 0;
      let categoriesCreated = 0;

      for (const item of items) {
        const catNameRaw = String(item.category || 'General').trim().slice(0, 250);
        const itemNameRaw = String(item.name || '').trim().slice(0, 250);
        const price = parseFloat(item.price || 0);

        if (!itemNameRaw || isNaN(price) || price < 0) continue;

        let categoryId = categoryMap.get(catNameRaw.toLowerCase());
        if (!categoryId) {
          categoryId = await CategoryRepository.create(restaurantId, {
            name: catNameRaw,
            description: 'Created via AI Menu Import',
            seq: categoryMap.size + 1
          });
          categoryMap.set(catNameRaw.toLowerCase(), categoryId);
          categoriesCreated++;
        }

        const skuVal = item.sku ? String(item.sku).trim().slice(0, 50) : '';
        const itemKey = getBulkItemKey(categoryId, itemNameRaw, skuVal);
        const existingItemId = itemMap.get(itemKey);

        const isWeight = item.is_weight_based !== undefined
          ? (item.is_weight_based === 1 || item.is_weight_based === true || item.is_weight_based === '1' || item.is_weight_based === 'WEIGHT' ? 1 : 0)
          : (['kg', 'gram', 'litre', 'ml'].includes(String(item.unit || item.base_unit || item.serving_unit || '').toLowerCase()) ? 1 : 0);
        const unitVal = item.base_unit || item.unit || item.serving_unit || (isWeight === 1 ? 'kg' : 'pcs');

        const itemData = {
          category_id: categoryId,
          name: itemNameRaw,
          price,
          gst_rate: parseFloat(item.gst_rate || 5),
          base_unit: unitVal,
          unit: unitVal,
          is_weight_based: isWeight,
          is_veg: parseInt(item.is_veg !== undefined ? item.is_veg : 1),
          spicy_level: parseInt(item.spicy_level || 0),
          description: String(item.description || '').slice(0, 2000),
          sku: skuVal || null,
          is_available: parseInt(item.is_available !== undefined ? item.is_available : 1)
        };

        if (existingItemId) {
          await MenuRepository.update(existingItemId, restaurantId, itemData);
          updated++;
        } else {
          const newItemId = await MenuRepository.create(restaurantId, itemData);
          itemMap.set(itemKey, newItemId);
          added++;
        }
      }

      await SuperAdminRepository.addAuditLog(restaurantId, req.user.id, 'MENU_BULK_SAVE', `Saved bulk menu items: Added ${added}, Updated ${updated}, Categories Created ${categoriesCreated}`, req.ip);

      return res.json({
        success: true,
        summary: {
          added,
          updated,
          categoriesCreated
        }
      });
    } catch (err) {
      console.error('[Bulk Save Menu Error]', err);
      return res.status(500).json({ error: err.message || 'Failed to save menu items.' });
    }
  }


  /**
   * GET /api/menu/check-barcode?barcode=XXX&sku=YYY&exclude_id=123
   * Check if a barcode or SKU is already assigned to another item in the store.
   * Used by the Add/Edit Item form to show inline duplicate warning.
   */
  static async checkBarcodeDuplicate(req, res) {
    try {
      const restaurantId = req.user.restaurant_id;
      const { barcode, sku, exclude_id } = req.query;
      const codeToCheck = (barcode || sku || '').trim();

      if (!codeToCheck) {
        return res.json({ duplicate: false });
      }

      const pool = require('../config/db');
      let query = 'SELECT id, name FROM menu_items WHERE restaurant_id = ? AND (barcode = ? OR sku = ?)';
      const params = [restaurantId, codeToCheck, codeToCheck];

      if (exclude_id) {
        query += ' AND id != ?';
        params.push(parseInt(exclude_id));
      }

      const [rows] = await pool.execute(query, params);
      if (rows.length > 0) {
        return res.json({ duplicate: true, existing_item: { id: rows[0].id, name: rows[0].name } });
      }
      return res.json({ duplicate: false });
    } catch (err) {
      console.error('[checkBarcodeDuplicate Error]', err);
      return res.status(500).json({ error: 'Failed to check barcode.' });
    }
  }
}

module.exports = MenuController;
