import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany, requirePlatformOwner } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();

// Apply audit logging to mutating routes
router.use(auditMiddleware({ resource: 'companies' }));

const insertCompanySchema = z.object({
  name: z.string().min(2).max(200),
  tradingName: z.string().max(200).optional(),
  registrationNumber: z.string().max(100).optional(),
  taxNumber: z.string().max(100).optional(),
  industry: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  currency: z.string().max(10).optional(),
  timezone: z.string().max(100).optional(),
  status: z.enum(['active', 'suspended', 'inactive']).optional(),
  plan: z.string().max(100).optional(),
});

const updateCompanySchema = insertCompanySchema.partial();

// ---------------------------------------------------------------------------
// List companies (platform owner sees all; others see their own)
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = req.user && (await isPlatformOwner(req.user.id));

    let query = supabase.from('companies').select('*');
    if (!isOwner) {
      query = query.eq('id', req.companyId);
    }
    query = query.order('created_at', { ascending: false });

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ companies: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Get a single company
// ---------------------------------------------------------------------------

router.get('/:id', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('companies').select('*').eq('id', req.params.id).single();
    if (!isOwner) {
      query = query.eq('id', req.companyId);
    }
    const { data, error } = await query;
    if (error || !data) return res.status(404).json({ error: 'Company not found' });
    return res.json({ company: data });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create a company (platform owner only)
// ---------------------------------------------------------------------------

router.post('/', authenticate, requirePlatformOwner, async (req, res) => {
  try {
    const payload = insertCompanySchema.parse(req.body);
    const { data, error } = await supabaseAdmin
      .from('companies')
      .insert({
        name: payload.name,
        trading_name: payload.tradingName,
        registration_number: payload.registrationNumber,
        tax_number: payload.taxNumber,
        industry: payload.industry,
        country: payload.country,
        currency: payload.currency || 'ZAR',
        timezone: payload.timezone || 'Africa/Johannesburg',
        status: payload.status || 'active',
        plan: payload.plan || 'starter',
        subscription_status: 'active',
        settings: {
          branding: { primaryColor: '#2563eb', logoUrl: null },
          modules: {},
        },
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: data.id,
      action: 'companies:create',
      resource: 'companies',
      resourceId: data.id,
      details: { name: data.name },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ company: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create company' });
  }
});

// ---------------------------------------------------------------------------
// Update a company (platform owner only)
// ---------------------------------------------------------------------------

router.put('/:id', authenticate, requirePlatformOwner, async (req, res) => {
  try {
    const payload = updateCompanySchema.parse(req.body);
    const { data, error } = await supabaseAdmin
      .from('companies')
      .update({
        ...payload,
        updated_at: new Date().toISOString(),
      })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Company not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: data.id,
      action: 'companies:update',
      resource: 'companies',
      resourceId: data.id,
      details: payload,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ company: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update company' });
  }
});

// ---------------------------------------------------------------------------
// Suspend / activate a company (platform owner only)
// ---------------------------------------------------------------------------

router.patch('/:id/status', authenticate, requirePlatformOwner, async (req, res) => {
  try {
    const { status } = z.object({ status: z.enum(['active', 'suspended', 'inactive']) }).parse(req.body);
    const { data, error } = await supabaseAdmin
      .from('companies')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Company not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: data.id,
      action: 'companies:change_status',
      resource: 'companies',
      resourceId: data.id,
      details: { status },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ company: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update company status' });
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
