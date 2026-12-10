import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'invoices' }));

const insertInvoiceSchema = z.object({
  customerId: z.string().uuid(),
  quoteId: z.string().uuid().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  paymentTerms: z.string().max(100).optional().default('Net 30'),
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

const updateInvoiceSchema = insertInvoiceSchema.partial();

// ---------------------------------------------------------------------------
// List invoices (scoped to company)
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('invoices')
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
    if (search) query = query.ilike('invoice_number', `%${search}%`);
    if (limit) query = query.limit(parseInt(limit, 10));
    else query = query.limit(100);

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ invoices: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Get a single invoice with items and payments
// ---------------------------------------------------------------------------

router.get('/:id', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('invoices')
      .select(`
        *,
        customer:customers(*),
        employee:employees(id, employee_number, first_name, last_name),
        items:invoice_items(*),
        payments:invoice_payments(*)
      `)
      .eq('id', req.params.id)
      .single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data, error } = await query;
    if (error || !data) return res.status(404).json({ error: 'Invoice not found' });
    return res.json({ invoice: data });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create an invoice (optionally from a quote)
// ---------------------------------------------------------------------------

router.post('/', authenticate, requirePermission('invoices.create'), async (req, res) => {
  try {
    const payload = insertInvoiceSchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    // Auto-generate invoice number
    const { data: last } = await supabase
      .from('invoices')
      .select('invoice_number')
      .eq('company_id', companyId)
      .order('invoice_number', { ascending: false })
      .limit(1)
      .single();
    let next = 1;
    if (last && last.invoice_number) {
      const m = last.invoice_number.match(/INV-(\d+)/);
      if (m) next = parseInt(m[1], 10) + 1;
    }
    const invoiceNumber = `INV-${String(next).padStart(6, '0')}`;

    // Calculate totals from items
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

    const total = subtotal + taxTotal;

    const { data, error } = await supabase
      .from('invoices')
      .insert({
        company_id: companyId,
        customer_id: payload.customerId,
        quote_id: payload.quoteId,
        invoice_number: invoiceNumber,
        status: 'draft',
        subtotal,
        tax_total: taxTotal,
        total,
        amount_paid: 0,
        balance_due: total,
        payment_terms: payload.paymentTerms,
        due_date: payload.dueDate || null,
        notes: payload.notes || null,
        created_by: req.employeeId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    // Insert invoice items
    if (itemsWithDefaults.length > 0) {
      await supabase.from('invoice_items').insert(
        itemsWithDefaults.map((it) => ({ ...it, invoice_id: data.id, created_at: new Date().toISOString() }))
      );
    }

    // If created from an accepted quote, mark quote as invoiced
    if (payload.quoteId) {
      await supabase.from('quotes').update({ status: 'invoiced', updated_at: new Date().toISOString() }).eq('id', payload.quoteId);
    }

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'invoices:create',
      resource: 'invoices',
      resourceId: data.id,
      details: { invoiceNumber, customerId: payload.customerId, total },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ invoice: { ...data, items: itemsWithDefaults } });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create invoice' });
  }
});

// ---------------------------------------------------------------------------
// Record a payment against an invoice
// ---------------------------------------------------------------------------

router.post('/:id/payments', authenticate, requirePermission('invoices.update'), async (req, res) => {
  try {
    const { amount, paymentMethod, reference, paymentDate, notes } = z.object({
      amount: z.number().positive(),
      paymentMethod: z.string().max(100).optional(),
      reference: z.string().max(200).optional().nullable(),
      paymentDate: z.string().optional(),
      notes: z.string().max(1000).optional().nullable(),
    }).parse(req.body);

    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('invoices').select('id, company_id, total, amount_paid, balance_due, status').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: invoice, error: e1 } = await query;
    if (e1 || !invoice) return res.status(404).json({ error: 'Invoice not found' });

    if (amount > invoice.balance_due) {
      return res.status(400).json({ error: 'Payment amount exceeds balance due' });
    }

    const newPaid = parseFloat((invoice.amount_paid + amount).toFixed(2));
    const newBalance = parseFloat((invoice.balance_due - amount).toFixed(2));
    const newStatus = newBalance <= 0 ? 'paid' : newPaid > 0 ? 'partially_paid' : invoice.status;

    const { data: payment, error: pErr } = await supabase
      .from('invoice_payments')
      .insert({
        invoice_id: invoice.id,
        amount,
        payment_method: paymentMethod || null,
        reference: reference || null,
        payment_date: paymentDate || new Date().toISOString(),
        notes: notes || null,
        recorded_by: req.user.id,
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (pErr) throw pErr;

    const { data: updated, error: uErr } = await supabase
      .from('invoices')
      .update({
        amount_paid: newPaid,
        balance_due: newBalance,
        status: newStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', invoice.id)
      .select()
      .single();

    if (uErr) throw uErr;

    await auditLog({
      employeeId: req.user.id,
      companyId: invoice.company_id,
      action: 'invoices:payment',
      resource: 'invoices',
      resourceId: invoice.id,
      details: { amount, paymentMethod, reference, newBalance, newStatus },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ payment, invoice: updated });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to record payment' });
  }
});

// ---------------------------------------------------------------------------
// Update an invoice (draft only)
// ---------------------------------------------------------------------------

router.put('/:id', authenticate, requirePermission('invoices.update'), async (req, res) => {
  try {
    const payload = updateInvoiceSchema.parse(req.body);
    const isOwner = await isPlatformOwner(req.user.id);

    let query = supabase.from('invoices').select('id, company_id, status').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Invoice not found' });
    if (existing.status !== 'draft') {
      return res.status(400).json({ error: 'Only draft invoices can be updated' });
    }

    const { data, error } = await supabase
      .from('invoices')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Invoice not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'invoices:update',
      resource: 'invoices',
      resourceId: data.id,
      details: payload,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ invoice: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update invoice' });
  }
});

// ---------------------------------------------------------------------------
// Void / credit note for an invoice
// ---------------------------------------------------------------------------

router.post('/:id/void', authenticate, requirePermission('invoices.void'), async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('invoices').select('id, company_id, status, balance_due, amount_paid').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Invoice not found' });
    if (existing.status === 'paid') {
      return res.status(400).json({ error: 'Cannot void a fully paid invoice; issue a credit note instead' });
    }

    const { data, error } = await supabase
      .from('invoices')
      .update({ status: 'voided', updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Invoice not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'invoices:void',
      resource: 'invoices',
      resourceId: data.id,
      details: { invoiceNumber: existing.invoice_number },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ invoice: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to void invoice' });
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
