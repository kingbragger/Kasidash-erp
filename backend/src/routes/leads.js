import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'leads' }));

const insertLeadSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email().optional().nullable(),
  phone: z.string().max(50).optional().nullable(),
  companyName: z.string().max(200).optional().nullable(),
  status: z.enum(['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'converted', 'lost']).default('new'),
  source: z.string().max(100).optional(),
  score: z.number().int().min(0).max(100).optional().default(0),
  value: z.number().optional().nullable(),
  assignedTo: z.string().uuid().optional().nullable(),
  notes: z.string().max(2000).optional(),
  customerId: z.string().uuid().optional().nullable(),
});

const updateLeadSchema = insertLeadSchema.partial();

// ---------------------------------------------------------------------------
// List leads (scoped to company)
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('leads')
      .select(`
        *,
        assignedEmployee:employees(id, employee_number, first_name, last_name),
        customer:customers(id, company_name, first_name, last_name)
      `)
      .order('created_at', { ascending: false });

    if (!isOwner) query = query.eq('company_id', req.companyId);

    const { status, assignedTo, search, limit } = req.query;
    if (status) query = query.eq('status', status);
    if (assignedTo) query = query.eq('assigned_to', assignedTo);
    if (search) {
      query = query.or(`first_name.ilike.%${search}%,last_name.ilike.%${search}%,email.ilike.%${search}%,company_name.ilike.%${search}%`);
    }
    if (limit) query = query.limit(parseInt(limit, 10));
    else query = query.limit(100);

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ leads: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Get a single lead
// ---------------------------------------------------------------------------

router.get('/:id', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('leads')
      .select(`
        *,
        assignedEmployee:employees(id, employee_number, first_name, last_name),
        customer:customers(*),
        communications:lead_communications(*, employee:employees(first_name, last_name))
      `)
      .eq('id', req.params.id)
      .single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data, error } = await query;
    if (error || !data) return res.status(404).json({ error: 'Lead not found' });
    return res.json({ lead: data });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create a lead
// ---------------------------------------------------------------------------

router.post('/', authenticate, requirePermission('leads.create'), async (req, res) => {
  try {
    const payload = insertLeadSchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    const { data, error } = await supabase
      .from('leads')
      .insert({
        company_id: companyId,
        first_name: payload.firstName,
        last_name: payload.lastName,
        email: payload.email || null,
        phone: payload.phone || null,
        company_name: payload.companyName || null,
        status: payload.status,
        source: payload.source,
        score: payload.score,
        value: payload.value || null,
        assigned_to: payload.assignedTo || null,
        notes: payload.notes || null,
        customer_id: payload.customerId || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'leads:create',
      resource: 'leads',
      resourceId: data.id,
      details: { name: `${data.first_name} ${data.last_name}`, status: data.status },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ lead: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create lead' });
  }
});

// ---------------------------------------------------------------------------
// Update a lead
// ---------------------------------------------------------------------------

router.put('/:id', authenticate, requirePermission('leads.update'), async (req, res) => {
  try {
    const payload = updateLeadSchema.parse(req.body);
    const isOwner = await isPlatformOwner(req.user.id);

    let query = supabase.from('leads').select('id, company_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Lead not found' });

    const { data, error } = await supabase
      .from('leads')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Lead not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'leads:update',
      resource: 'leads',
      resourceId: data.id,
      details: payload,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ lead: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update lead' });
  }
});

// ---------------------------------------------------------------------------
// Convert a lead to a customer (and optionally opportunity)
// ---------------------------------------------------------------------------

router.post('/:id/convert', authenticate, requirePermission('leads.update'), async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('leads').select('*').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: lead, error: e1 } = await query;
    if (e1 || !lead) return res.status(404).json({ error: 'Lead not found' });

    const companyId = lead.company_id;

    // Create customer from lead
    const { data: customer, error: cErr } = await supabase
      .from('customers')
      .insert({
        company_id: companyId,
        company_name: lead.company_name,
        first_name: lead.first_name,
        last_name: lead.last_name,
        email: lead.email,
        phone: lead.phone,
        status: 'active',
        lead_source: lead.source,
        assigned_to: lead.assigned_to,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (cErr) throw cErr;

    // Mark lead as converted
    await supabase
      .from('leads')
      .update({ status: 'converted', customer_id: customer.id, updated_at: new Date().toISOString() })
      .eq('id', lead.id);

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'leads:convert',
      resource: 'leads',
      resourceId: lead.id,
      details: { customerId: customer.id },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Lead converted to customer', customer, leadId: lead.id });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Lead conversion failed' });
  }
});

// ---------------------------------------------------------------------------
// Delete a lead
// ---------------------------------------------------------------------------

router.delete('/:id', authenticate, requirePermission('leads.delete'), async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('leads').select('id, company_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Lead not found' });

    const { error } = await supabase.from('leads').delete().eq('id', req.params.id);
    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'leads:delete',
      resource: 'leads',
      resourceId: req.params.id,
      details: {},
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Lead deleted' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to delete lead' });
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
