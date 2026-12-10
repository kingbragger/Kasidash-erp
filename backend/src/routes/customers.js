import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'customers' }));

const insertCustomerSchema = z.object({
  companyName: z.string().max(200).optional(),
  firstName: z.string().max(100).optional(),
  lastName: z.string().max(100).optional(),
  email: z.string().email().max(200).optional().nullable(),
  phone: z.string().max(50).optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  city: z.string().max(100).optional().nullable(),
  country: z.string().max(100).optional().nullable(),
  taxNumber: z.string().max(100).optional().nullable(),
  customerType: z.enum(['individual', 'business']).default('individual'),
  status: z.enum(['active', 'inactive', 'blacklisted']).default('active'),
  tags: z.array(z.string()).optional(),
  leadSource: z.string().max(100).optional(),
  assignedTo: z.string().uuid().optional().nullable(),
});

const updateCustomerSchema = insertCustomerSchema.partial();

// ---------------------------------------------------------------------------
// List customers (scoped to company)
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('customers')
      .select(`
        *,
        assignedEmployee:employees(id, employee_number, first_name, last_name)
      `)
      .order('created_at', { ascending: false });

    if (!isOwner) query = query.eq('company_id', req.companyId);

    // Filters
    const { status, customerType, search, assignedTo, limit } = req.query;
    if (status) query = query.eq('status', status);
    if (customerType) query = query.eq('customer_type', customerType);
    if (assignedTo) query = query.eq('assigned_to', assignedTo);
    if (search) {
      query = query.or(`first_name.ilike.%${search}%,last_name.ilike.%${search}%,company_name.ilike.%${search}%,email.ilike.%${search}%`);
    }
    if (limit) query = query.limit(parseInt(limit, 10));
    else query = query.limit(100);

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ customers: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Get a single customer
// ---------------------------------------------------------------------------

router.get('/:id', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('customers')
      .select(`
        *,
        assignedEmployee:employees(id, employee_number, first_name, last_name),
        opportunities:opportunities(*, employee:employees(first_name, last_name)),
        quotes:quotes(*),
        invoices:invoices(*)
      `)
      .eq('id', req.params.id)
      .single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data, error } = await query;
    if (error || !data) return res.status(404).json({ error: 'Customer not found' });
    return res.json({ customer: data });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create a customer
// ---------------------------------------------------------------------------

router.post('/', authenticate, requirePermission('customers.create'), async (req, res) => {
  try {
    const payload = insertCustomerSchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    // Duplicate detection by email within company
    if (payload.email) {
      const { data: existing } = await supabase
        .from('customers')
        .select('id')
        .eq('company_id', companyId)
        .eq('email', payload.email)
        .single();
      if (existing) {
        return res.status(409).json({ error: 'A customer with this email already exists' });
      }
    }

    const { data, error } = await supabase
      .from('customers')
      .insert({
        company_id: companyId,
        company_name: payload.companyName,
        first_name: payload.firstName,
        last_name: payload.lastName,
        email: payload.email || null,
        phone: payload.phone || null,
        address: payload.address || null,
        city: payload.city || null,
        country: payload.country || null,
        tax_number: payload.taxNumber || null,
        customer_type: payload.customerType,
        status: payload.status,
        tags: payload.tags || [],
        lead_source: payload.leadSource,
        assigned_to: payload.assignedTo || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'customers:create',
      resource: 'customers',
      resourceId: data.id,
      details: { name: data.company_name || `${data.first_name} ${data.last_name}` },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ customer: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create customer' });
  }
});

// ---------------------------------------------------------------------------
// Update a customer
// ---------------------------------------------------------------------------

router.put('/:id', authenticate, requirePermission('customers.update'), async (req, res) => {
  try {
    const payload = updateCustomerSchema.parse(req.body);
    const isOwner = await isPlatformOwner(req.user.id);

    let query = supabase.from('customers').select('id, company_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Customer not found' });

    const { data, error } = await supabase
      .from('customers')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Customer not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'customers:update',
      resource: 'customers',
      resourceId: data.id,
      details: payload,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ customer: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update customer' });
  }
});

// ---------------------------------------------------------------------------
// Delete a customer
// ---------------------------------------------------------------------------

router.delete('/:id', authenticate, requirePermission('customers.delete'), async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('customers').select('id, company_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Customer not found' });

    const { error } = await supabase.from('customers').delete().eq('id', req.params.id);
    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'customers:delete',
      resource: 'customers',
      resourceId: req.params.id,
      details: {},
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Customer deleted' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to delete customer' });
  }
});

// ---------------------------------------------------------------------------
// Bulk assign leads/customers to employees
// ---------------------------------------------------------------------------

router.post('/bulk-assign', authenticate, requirePermission('customers.update'), async (req, res) => {
  try {
    const { customerIds, assignedTo } = z.object({
      customerIds: z.array(z.string().uuid()),
      assignedTo: z.string().uuid(),
    }).parse(req.body);

    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('customers').select('id, company_id').in('id', customerIds);
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: customers, error: e1 } = await query;
    if (e1) throw e1;

    const companyIds = new Set(customers.map((c) => c.company_id));
    if (!isOwner && companyIds.size !== 1) {
      return res.status(403).json({ error: 'Cannot bulk-assign across companies' });
    }

    const { error } = await supabase
      .from('customers')
      .update({ assigned_to: assignedTo, updated_at: new Date().toISOString() })
      .in('id', customerIds);
    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'customers:bulk_assign',
      resource: 'customers',
      resourceId: null,
      details: { count: customerIds.length, assignedTo },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: `${customerIds.length} customers assigned`, assignedTo });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Bulk assign failed' });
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
