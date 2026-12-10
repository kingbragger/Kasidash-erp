import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'procurement' }));

// ---------------------------------------------------------------------------
// Suppliers
// ---------------------------------------------------------------------------

router.get('/suppliers', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('suppliers')
      .select('*')
      .order('name', { ascending: true });
    if (error) throw error;
    return res.json({ suppliers: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/suppliers', authenticate, requirePermission('procurement.suppliers.manage'), async (req, res) => {
  try {
    const payload = z.object({
      name: z.string().min(1).max(200),
      contactPerson: z.string().max(200).optional().nullable(),
      email: z.string().email().optional().nullable(),
      phone: z.string().max(50).optional().nullable(),
      address: z.string().max(500).optional().nullable(),
      taxNumber: z.string().max(100).optional().nullable(),
      paymentTerms: z.string().max(100).optional().nullable(),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('suppliers')
      .insert({
        company_id: req.companyId,
        name: payload.name,
        contact_person: payload.contactPerson,
        email: payload.email,
        phone: payload.phone,
        address: payload.address,
        tax_number: payload.taxNumber,
        payment_terms: payload.paymentTerms,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'procurement:supplier_create',
      resource: 'suppliers',
      resourceId: data.id,
      details: { name: data.name },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ supplier: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create supplier' });
  }
});

// ---------------------------------------------------------------------------
// Purchase Orders
// ---------------------------------------------------------------------------

router.get('/purchase-orders', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('purchase_orders')
      .select(`
        *,
        supplier:suppliers(id, name),
        employee:employees(id, employee_number, first_name, last_name)
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ purchaseOrders: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/purchase-orders', authenticate, requirePermission('procurement.pos.create'), async (req, res) => {
  try {
    const payload = z.object({
      supplierId: z.string().uuid(),
      expectedDate: z.string().optional().nullable(),
      notes: z.string().max(2000).optional().nullable(),
      items: z.array(z.object({
        productId: z.string().uuid().optional().nullable(),
        description: z.string().min(1).max(500),
        quantity: z.number().min(0.0001),
        unitPrice: z.number().min(0),
      })).min(1),
    }).parse(req.body);

    // Auto PO number
    const { data: last } = await supabase.from('purchase_orders').select('po_number').eq('company_id', req.companyId).order('po_number', { ascending: false }).limit(1).single();
    let next = 1;
    if (last && last.po_number) {
      const m = last.po_number.match(/PO-(\d+)/);
      if (m) next = parseInt(m[1], 10) + 1;
    }
    const poNumber = `PO-${String(next).padStart(6, '0')}`;

    let total = 0;
    const items = payload.items.map((it) => {
      const line = it.quantity * it.unitPrice;
      total += line;
      return { product_id: it.productId, description: it.description, quantity: it.quantity, unit_price: it.unitPrice, line_total: line };
    });

    const { data, error } = await supabase
      .from('purchase_orders')
      .insert({
        company_id: req.companyId,
        supplier_id: payload.supplierId,
        po_number: poNumber,
        status: 'pending',
        total,
        expected_date: payload.expectedDate || null,
        notes: payload.notes || null,
        created_by: req.employeeId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await supabase.from('purchase_order_items').insert(items.map((it) => ({ ...it, purchase_order_id: data.id, created_at: new Date().toISOString() })));

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'procurement:po_create',
      resource: 'purchase_orders',
      resourceId: data.id,
      details: { poNumber, total },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ purchaseOrder: { ...data, items } });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create purchase order' });
  }
});

async function isPlatformOwner(userId) {
  if (!userId) return false;
  const { data } = await supabase.from('employees').select('is_platform_owner').eq('user_id', userId).single();
  return Boolean(data && data.is_platform_owner === true);
}

export default router;
