import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'products' }));

const insertProductSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  type: z.enum(['physical_product', 'digital_product', 'service', 'subscription']).default('service'),
  category: z.string().max(100).optional(),
  sku: z.string().max(100).optional(),
  barcode: z.string().max(100).optional(),
  standardPrice: z.number().min(0),
  promotionalPrice: z.number().min(0).optional().nullable(),
  costPrice: z.number().min(0).optional().nullable(),
  taxRate: z.number().min(0).max(100).optional().default(0),
  taxInclusive: z.boolean().optional().default(true),
  stockQuantity: z.number().int().optional().default(0),
  reorderLevel: z.number().int().optional().default(0),
  trackInventory: z.boolean().optional().default(true),
  commissionRate: z.number().min(0).max(100).optional().default(0),
  commissionFixed: z.number().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
  imageUrl: z.string().max(500).optional().nullable(),
  warehouseId: z.string().uuid().optional().nullable(),
});

const updateProductSchema = insertProductSchema.partial();

// ---------------------------------------------------------------------------
// List products (scoped to company)
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('products')
      .select(`
        *,
        warehouse:warehouses(id, name, location)
      `)
      .order('created_at', { ascending: false });

    if (!isOwner) query = query.eq('company_id', req.companyId);

    const { type, category, isActive, search, limit } = req.query;
    if (type) query = query.eq('type', type);
    if (category) query = query.eq('category', category);
    if (isActive !== undefined) query = query.eq('is_active', isActive === 'true');
    if (search) {
      query = query.or(`name.ilike.%${search}%,description.ilike.%${search}%,sku.ilike.%${search}%,barcode.ilike.%${search}%`);
    }
    if (limit) query = query.limit(parseInt(limit, 10));
    else query = query.limit(100);

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ products: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Get a single product
// ---------------------------------------------------------------------------

router.get('/:id', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('products')
      .select(`
        *,
        warehouse:warehouses(id, name, location)
      `)
      .eq('id', req.params.id)
      .single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data, error } = await query;
    if (error || !data) return res.status(404).json({ error: 'Product not found' });
    return res.json({ product: data });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create a product
// ---------------------------------------------------------------------------

router.post('/', authenticate, requirePermission('products.create'), async (req, res) => {
  try {
    const payload = insertProductSchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    // SKU uniqueness within company
    if (payload.sku) {
      const { data: existing } = await supabase
        .from('products')
        .select('id')
        .eq('company_id', companyId)
        .eq('sku', payload.sku)
        .single();
      if (existing) return res.status(409).json({ error: 'SKU already exists in this company' });
    }

    const { data, error } = await supabase
      .from('products')
      .insert({
        company_id: companyId,
        name: payload.name,
        description: payload.description || null,
        type: payload.type,
        category: payload.category || null,
        sku: payload.sku || null,
        barcode: payload.barcode || null,
        standard_price: payload.standardPrice,
        promotional_price: payload.promotionalPrice,
        cost_price: payload.costPrice || null,
        tax_rate: payload.taxRate,
        tax_inclusive: payload.taxInclusive,
        stock_quantity: payload.stockQuantity,
        reorder_level: payload.reorderLevel,
        track_inventory: payload.trackInventory,
        commission_rate: payload.commissionRate,
        commission_fixed: payload.commissionFixed,
        is_active: payload.isActive,
        image_url: payload.imageUrl,
        warehouse_id: payload.warehouseId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'products:create',
      resource: 'products',
      resourceId: data.id,
      details: { name: data.name, sku: data.sku },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ product: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create product' });
  }
});

// ---------------------------------------------------------------------------
// Update a product
// ---------------------------------------------------------------------------

router.put('/:id', authenticate, requirePermission('products.update'), async (req, res) => {
  try {
    const payload = updateProductSchema.parse(req.body);
    const isOwner = await isPlatformOwner(req.user.id);

    let query = supabase.from('products').select('id, company_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Product not found' });

    // SKU uniqueness check
    if (payload.sku && payload.sku !== existing.sku) {
      const { data: dup } = await supabase
        .from('products')
        .select('id')
        .eq('company_id', existing.company_id)
        .eq('sku', payload.sku)
        .single();
      if (dup) return res.status(409).json({ error: 'SKU already exists in this company' });
    }

    const { data, error } = await supabase
      .from('products')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Product not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'products:update',
      resource: 'products',
      resourceId: data.id,
      details: payload,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ product: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update product' });
  }
});

// ---------------------------------------------------------------------------
// Archive / deactivate a product
// ---------------------------------------------------------------------------

router.patch('/:id/archive', authenticate, requirePermission('products.update'), async (req, res) => {
  try {
    const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
    const isOwner = await isPlatformOwner(req.user.id);

    let query = supabase.from('products').select('id, company_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Product not found' });

    const { data, error } = await supabase
      .from('products')
      .update({ is_active: isActive, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Product not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: `products:${isActive ? 'activate' : 'archive'}`,
      resource: 'products',
      resourceId: data.id,
      details: { isActive },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ product: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update product status' });
  }
});

// ---------------------------------------------------------------------------
// Delete a product
// ---------------------------------------------------------------------------

router.delete('/:id', authenticate, requirePermission('products.delete'), async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('products').select('id, company_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Product not found' });

    const { error } = await supabase.from('products').delete().eq('id', req.params.id);
    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'products:delete',
      resource: 'products',
      resourceId: req.params.id,
      details: {},
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Product deleted' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to delete product' });
  }
});

async function isPlatformOwner(userId) {
  if (!userId) return false;
  const { data } = await supabase
    .from('employees')
    .select('is_platform_owner')
    .eq('user_id', userId)
    .single();
  return Boolean(data && data.is_platform_owner === true);
}

export default router;
