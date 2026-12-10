import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'manufacturing' }));

// ---------------------------------------------------------------------------
// Bills of Materials (BOM)
// ---------------------------------------------------------------------------

router.get('/boms', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('bills_of_materials')
      .select(`
        *,
        product:products(id, name, sku),
        components:bom_components(*, component:products(id, name, sku))
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ boms: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/boms', authenticate, requirePermission('manufacturing.boms.manage'), async (req, res) => {
  try {
    const payload = z.object({
      productId: z.string().uuid(),
      name: z.string().min(1).max(200),
      version: z.string().max(50).optional().default('1.0'),
      components: z.array(z.object({
        componentProductId: z.string().uuid(),
        quantity: z.number().min(0.0001),
        unit: z.string().max(50).optional().default('units'),
      })).min(1),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('bills_of_materials')
      .insert({
        company_id: req.companyId,
        product_id: payload.productId,
        name: payload.name,
        version: payload.version,
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await supabase.from('bom_components').insert(
      payload.components.map((c) => ({
        bom_id: data.id,
        component_product_id: c.componentProductId,
        quantity: c.quantity,
        unit: c.unit,
        created_at: new Date().toISOString(),
      }))
    );

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'manufacturing:bom_create',
      resource: 'bills_of_materials',
      resourceId: data.id,
      details: { productId: payload.productId, componentCount: payload.components.length },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ bom: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create BOM' });
  }
});

// ---------------------------------------------------------------------------
// Production Orders
// ---------------------------------------------------------------------------

router.get('/production-orders', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('production_orders')
      .select(`
        *,
        product:products(id, name, sku),
        employee:employees(id, employee_number, first_name, last_name)
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ productionOrders: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/production-orders', authenticate, requirePermission('manufacturing.production.manage'), async (req, res) => {
  try {
    const payload = z.object({
      productId: z.string().uuid(),
      quantityToProduce: z.number().min(0.0001),
      scheduledStart: z.string().optional().nullable(),
      scheduledEnd: z.string().optional().nullable(),
      workCentre: z.string().max(200).optional().nullable(),
      notes: z.string().max(2000).optional().nullable(),
    }).parse(req.body);

    const { data: last } = await supabase.from('production_orders').select('order_number').eq('company_id', req.companyId).order('order_number', { ascending: false }).limit(1).single();
    let next = 1;
    if (last && last.order_number) {
      const m = last.order_number.match(/WO-(\d+)/);
      if (m) next = parseInt(m[1], 10) + 1;
    }
    const orderNumber = `WO-${String(next).padStart(6, '0')}`;

    const { data, error } = await supabase
      .from('production_orders')
      .insert({
        company_id: req.companyId,
        order_number: orderNumber,
        product_id: payload.productId,
        quantity_to_produce: payload.quantityToProduce,
        status: 'scheduled',
        scheduled_start: payload.scheduledStart || null,
        scheduled_end: payload.scheduledEnd || null,
        work_centre: payload.workCentre || null,
        notes: payload.notes || null,
        created_by: req.employeeId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'manufacturing:production_order_create',
      resource: 'production_orders',
      resourceId: data.id,
      details: { orderNumber, productId: payload.productId, quantity: payload.quantityToProduce },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ productionOrder: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create production order' });
  }
});

// ---------------------------------------------------------------------------
// Work centres
// ---------------------------------------------------------------------------

router.get('/work-centres', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase.from('work_centres').select('*').order('name', { ascending: true });
    if (error) throw error;
    return res.json({ workCentres: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

async function isPlatformOwner(userId) {
  if (!userId) return false;
  const { data } = await supabase.from('employees').select('is_platform_owner').eq('user_id', userId).single();
  return Boolean(data && data.is_platform_owner === true);
}

export default router;
