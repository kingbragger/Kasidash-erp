import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'opportunities' }));

const insertOpportunitySchema = z.object({
  customerId: z.string().uuid(),
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  value: z.number().min(0),
  currency: z.string().max(10).optional().default('ZAR'),
  stage: z.enum(['qualification', 'proposal', 'negotiation', 'won', 'lost']).default('qualification'),
  probability: z.number().int().min(0).max(100).optional().default(0),
  expectedCloseDate: z.string().optional().nullable(),
  assignedTo: z.string().uuid().optional().nullable(),
  source: z.string().max(100).optional(),
});

const updateOpportunitySchema = insertOpportunitySchema.partial();

// ---------------------------------------------------------------------------
// List opportunities (scoped to company)
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('opportunities')
      .select(`
        *,
        customer:customers(id, company_name, first_name, last_name, email),
        assignedEmployee:employees(id, employee_number, first_name, last_name)
      `)
      .order('created_at', { ascending: false });

    if (!isOwner) query = query.eq('company_id', req.companyId);

    const { stage, assignedTo, search, limit } = req.query;
    if (stage) query = query.eq('stage', stage);
    if (assignedTo) query = query.eq('assigned_to', assignedTo);
    if (search) {
      query = query.ilike('title', `%${search}%`);
    }
    if (limit) query = query.limit(parseInt(limit, 10));
    else query = query.limit(100);

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ opportunities: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Get a single opportunity
// ---------------------------------------------------------------------------

router.get('/:id', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('opportunities')
      .select(`
        *,
        customer:customers(*),
        assignedEmployee:employees(id, employee_number, first_name, last_name),
        quotes:quotes(*),
        invoices:invoices(*)
      `)
      .eq('id', req.params.id)
      .single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data, error } = await query;
    if (error || !data) return res.status(404).json({ error: 'Opportunity not found' });
    return res.json({ opportunity: data });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create an opportunity
// ---------------------------------------------------------------------------

router.post('/', authenticate, requirePermission('opportunities.create'), async (req, res) => {
  try {
    const payload = insertOpportunitySchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    const { data, error } = await supabase
      .from('opportunities')
      .insert({
        company_id: companyId,
        customer_id: payload.customerId,
        title: payload.title,
        description: payload.description || null,
        value: payload.value,
        currency: payload.currency,
        stage: payload.stage,
        probability: payload.probability,
        expected_close_date: payload.expectedCloseDate || null,
        assigned_to: payload.assignedTo || null,
        source: payload.source || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'opportunities:create',
      resource: 'opportunities',
      resourceId: data.id,
      details: { title: data.title, value: data.value, stage: data.stage },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ opportunity: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create opportunity' });
  }
});

// ---------------------------------------------------------------------------
// Update an opportunity
// ---------------------------------------------------------------------------

router.put('/:id', authenticate, requirePermission('opportunities.update'), async (req, res) => {
  try {
    const payload = updateOpportunitySchema.parse(req.body);
    const isOwner = await isPlatformOwner(req.user.id);

    let query = supabase.from('opportunities').select('id, company_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Opportunity not found' });

    const { data, error } = await supabase
      .from('opportunities')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Opportunity not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'opportunities:update',
      resource: 'opportunities',
      resourceId: data.id,
      details: payload,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ opportunity: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update opportunity' });
  }
});

// ---------------------------------------------------------------------------
// Delete an opportunity
// ---------------------------------------------------------------------------

router.delete('/:id', authenticate, requirePermission('opportunities.delete'), async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('opportunities').select('id, company_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: e1 } = await query;
    if (e1 || !existing) return res.status(404).json({ error: 'Opportunity not found' });

    const { error } = await supabase.from('opportunities').delete().eq('id', req.params.id);
    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'opportunities:delete',
      resource: 'opportunities',
      resourceId: req.params.id,
      details: {},
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Opportunity deleted' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to delete opportunity' });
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
