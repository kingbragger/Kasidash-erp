import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'quotes' }));

const insertQuoteSchema = z.object({
  customerId: z.string().uuid(),
  opportunityId: z.string().uuid().optional().nullable(),
  title: z.string().min(1).max(200).optional(),
  validUntil: z.string().optional().nullable(),
  paymentTerms: z.string().max(100).optional().default('Net 30'),
  discount: z.number().min(0).max(100).optional().default(0),
  notes: z.string().max(2000).optional().nullable(),
  items: z.array(z.object({
    productId: z.string().uuid().optional().nullable(),
    description: z.string().min(1).max(500),
    quantity: z.number().min(0.0001),
    unitPrice: z.number().min(0),
    taxRate: z.number().min(0).max(100).optional().default(0),
    discount: z.number().min(0).max(100).optional().default(0),
  })).min(1),
});

const updateQuoteSchema = insertQuoteSchema.partial();

// ---------------------------------------------------------------------------
// List quotes (scoped to company)
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('quotes')
      .select(`
        *,
        customer:customers(id, company_name, first_name, last_name, email),
        employee:employees(id, employee_number, first_name, last_name)
      `)
      .order('created_at', { ascending: false });

    if (!isOwner) query = query.eq('company_id', req.companyId);

    const { status, customerId, search, limit } = req.query;
    if (status) query = query.eq('status', status);
    if (customerId) query = query.eq('customer_id', customerId);
    if (search) query = query.ilike('quote_number', `%${search}%`);
    if (limit) query = query.limit(parseInt(limit, 10));
    else query = query.limit(100);

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ quotes: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Get a single quote with items
// ---------------------------------------------------------------------------

router.get('/:id', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('quotes')
      .select(`
        *,
        customer:customers(*),
        employee:employees(id, employee_number, first_name, last_name),
        items:quote_items(*)
      `)
      .eq('id', req.params.id)
      .single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data, error } = await query;
    if (error || !data) return res.status(404).json({ error: 'Quote not found' });
    return res.json({ quote: data });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create a quote (with auto-numbering)
// ---------------------------------------------------------------------------

router.post('/', authenticate, requirePermission('quotes.create'), async (req, res) => {
  try {
    const payload = insertQuoteSchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    // Auto-generate quote number
    const { data: last } = await supabase
      .from('quotes')
      .select('quote_number')
      .eq('company_id', companyId)
      .order('quote_number', { ascending: false })
      .limit(1)
      .single();
    let next = 1;
    if (last && last.quote_number) {
      const m = last.quote_number.match(/Q-(\d+)/);
      if (m) next = parseInt(m[1], 10) + 1;
    }
    const quoteNumber = `Q-${String(next).padStart(6, '0')}`;

    // Calculate totals
    let subtotal = 0;
    let taxTotal = 0;
    const itemsWithDefaults = payload.items.map((item) => {
      const lineSubtotal = item.quantity * item.unitPrice;
      const lineDiscount = lineSubtotal * (item.discount / 100);
      const taxable = lineSubtotal - lineDiscount;
      const tax = taxable * (item.taxRate / 100);
      subtotal += lineSubtotal - lineDiscount;
      taxTotal += tax;
      return {
        product_id: item.productId || null,
        description: item.description,
        quantity: item.quantity,
        unit_price: item.unitPrice,
        tax_rate: item.taxRate,
        discount: item.discount,
        line_total: taxable + tax,
      };
    });

    const discountTotal = subtotal * (payload.discount / 100);
    const total = subtotal - discountTotal + taxTotal;

    const { data, error } = await supabase
      .from('quotes')
      .insert({
        company_id: companyId,
        customer_id: payload.customerId,
        opportunity_id: payload.opportunityId,
        quote_number: quoteNumber,
        title: payload.title,
        status: 'draft',
        subtotal,
        discount_total: discountTotal,
        tax_total: taxTotal,
        total,
        valid_until: payload.validUntil || null,
        payment_terms: payload.paymentTerms,
        notes: payload.notes,
        created_by: req.employeeId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    // Insert quote items
    if (itemsWithDefaults.length > 0) {
      await supabase.from('quote_items').insert(
        itemsWithDefaults.map((it) => ({ ...it, quote_id: data.id, created_at: new Date().toISOString() }))
      );
    }

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'quotes:create',
      resource: 'quotes',
      resourceId: data.id,
      details: { quoteNumber, customerId: payload.customerId, total },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ quote: { ...data, items: itemsWithDefaults } });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create quote' });
  }
});

// ---------------------------------------------------------------------------
// Update a quote (draft only)
// ---------------------------------------------------------------------------

router.put('/:id', authenticate, requirePermission('quotes.update'), async (req, res) => {
  try {
    const payload = updateQuoteSchema.parse(req.body);
    const isOwner = await isPlatformOwner(req.user.id);

    let query = supabase.from('quotes').select('id, company_id, status').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Quote not found' });
    if (existing.status !== 'draft') {
      return res.status(400).json({ error: 'Only draft quotes can be updated' });
    }

    const { data, error } = await supabase
      .from('quotes')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Quote not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'quotes:update',
      resource: 'quotes',
      resourceId: data.id,
      details: payload,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ quote: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update quote' });
  }
});

// ---------------------------------------------------------------------------
// Send a quote via WhatsApp / email (mark as sent)
// ---------------------------------------------------------------------------

router.post('/:id/send', authenticate, requirePermission('quotes.send'), async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('quotes').select('id, company_id, status, customer_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Quote not found' });

    const { data, error } = await supabase
      .from('quotes')
      .update({ status: 'sent', sent_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Quote not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'quotes:send',
      resource: 'quotes',
      resourceId: data.id,
      details: { quoteNumber: existing.quote_number, customerId: existing.customer_id },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ quote: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to send quote' });
  }
});

// ---------------------------------------------------------------------------
// Accept / reject a quote
// ---------------------------------------------------------------------------

router.post('/:id/respond', authenticate, requirePermission('quotes.update'), async (req, res) => {
  try {
    const { response } = z.object({ response: z.enum(['accepted', 'rejected']) }).parse(req.body);
    const isOwner = await isPlatformOwner(req.user.id);

    let query = supabase.from('quotes').select('id, company_id, status, customer_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Quote not found' });
    if (existing.status !== 'sent') {
      return res.status(400).json({ error: 'Only sent quotes can be accepted or rejected' });
    }

    const { data, error } = await supabase
      .from('quotes')
      .update({ status: response, responded_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Quote not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: `quotes:${response}`,
      resource: 'quotes',
      resourceId: data.id,
      details: { quoteNumber: existing.quote_number },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ quote: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to respond to quote' });
  }
});

// ---------------------------------------------------------------------------
// Delete a quote (draft only)
// ---------------------------------------------------------------------------

router.delete('/:id', authenticate, requirePermission('quotes.delete'), async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('quotes').select('id, company_id, status').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Quote not found' });
    if (existing.status !== 'draft') {
      return res.status(400).json({ error: 'Only draft quotes can be deleted' });
    }

    const { error } = await supabase.from('quotes').delete().eq('id', req.params.id);
    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'quotes:delete',
      resource: 'quotes',
      resourceId: req.params.id,
      details: {},
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Quote deleted' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to delete quote' });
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
