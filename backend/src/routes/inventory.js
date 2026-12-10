import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'inventory' }));

// ---------------------------------------------------------------------------
// Warehouses
// ---------------------------------------------------------------------------

router.get('/warehouses', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase.from('warehouses').select('*').order('name', { ascending: true });
    if (error) throw error;
    return res.json({ warehouses: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/warehouses', authenticate, requirePermission('inventory.warehouses.manage'), async (req, res) => {
  try {
    const payload = z.object({
      name: z.string().min(1).max(200),
      location: z.string().max(500).optional().nullable(),
      managerId: z.string().uuid().optional().nullable(),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('warehouses')
      .insert({
        company_id: req.companyId,
        name: payload.name,
        location: payload.location || null,
        manager_id: payload.managerId || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'inventory:warehouse_create',
      resource: 'warehouses',
      resourceId: data.id,
      details: { name: data.name },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ warehouse: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create warehouse' });
  }
});

// ---------------------------------------------------------------------------
// Stock levels
// ---------------------------------------------------------------------------

router.get('/stock', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('stock_levels')
      .select(`
        *,
        product:products(id, name, sku),
        warehouse:warehouses(id, name, location)
      `)
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return res.json({ stock: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Stock movements
// ---------------------------------------------------------------------------

router.get('/movements', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('stock_movements')
      .select(`
        *,
        product:products(id, name, sku),
        employee:employees(id, employee_number, first_name, last_name)
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ movements: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/movements', authenticate, requirePermission('inventory.movements.create'), async (req, res) => {
  try {
    const payload = z.object({
      productId: z.string().uuid(),
      warehouseId: z.string().uuid(),
      movementType: z.enum(['in', 'out', 'transfer', 'adjustment', 'reservation']),
      quantity: z.number().int(),
      reference: z.string().max(200).optional().nullable(),
      notes: z.string().max(1000).optional().nullable(),
      toWarehouseId: z.string().uuid().optional().nullable(),
    }).parse(req.body);

    const { data: stock } = await supabase
      .from('stock_levels')
      .select('id, quantity, product_id, warehouse_id')
      .eq('product_id', payload.productId)
      .eq('warehouse_id', payload.warehouseId)
      .single();

    if (!stock) {
      return res.status(404).json({ error: 'Stock level not found for product/warehouse' });
    }

    let newQty = stock.quantity;
    if (payload.movementType === 'in' || payload.movementType === 'reservation') {
      newQty += payload.quantity;
    } else if (payload.movementType === 'out' || payload.movementType === 'adjustment') {
      newQty -= payload.quantity;
      if (newQty < 0) return res.status(400).json({ error: 'Insufficient stock - negative quantity not allowed' });
    }

    const { data: movement, error: mErr } = await supabase
      .from('stock_movements')
      .insert({
        company_id: req.companyId,
        product_id: payload.productId,
        warehouse_id: payload.warehouseId,
        movement_type: payload.movementType,
        quantity: payload.quantity,
        reference: payload.reference || null,
        notes: payload.notes || null,
        to_warehouse_id: payload.toWarehouseId || null,
        created_by: req.employeeId,
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (mErr) throw mErr;

    await supabase
      .from('stock_levels')
      .update({ quantity: newQty, updated_at: new Date().toISOString() })
      .eq('id', stock.id);

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'inventory:movement',
      resource: 'stock_movements',
      resourceId: movement.id,
      details: { productId: payload.productId, type: payload.movementType, quantity: payload.quantity },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ stockMovement: movement });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to record stock movement' });
  }
});

// ---------------------------------------------------------------------------
// Low stock report
// ---------------------------------------------------------------------------

router.get('/low-stock', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('stock_levels')
      .select(`
        *,
        product:products(id, name, sku, reorder_level)
      `)
      .where('quantity', '<=', supabase.from('products').select('reorder_level').eq('id', supabase.ref('product_id')));
    if (error) throw error;
    return res.json({ lowStock: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to generate low stock report' });
  }
});

async function isPlatformOwner(userId) {
  if (!userId) return false;
  const { data } = await supabase.from('employees').select('is_platform_owner').eq('user_id', userId).single();
  return Boolean(data && data.is_platform_owner === true);
}

export default router;
