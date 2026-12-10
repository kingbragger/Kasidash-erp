import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'subscriptions' }));

const planSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(1000).optional(),
  price: z.number().min(0),
  currency: z.string().max(10).optional().default('ZAR'),
  billingCycle: z.enum(['monthly', 'quarterly', 'yearly']).default('monthly'),
  trialDays: z.number().int().min(0).optional().default(14),
  employeeLimit: z.number().int().min(1).optional().default(10),
  moduleAccess: z.record(z.boolean()).optional().default({}),
  isActive: z.boolean().optional().default(true),
});

// ---------------------------------------------------------------------------
// List subscription plans (platform owner)
// ---------------------------------------------------------------------------

router.get('/plans', authenticate, async (_req, res) => {
  try {
    const { data, error } = await supabase.from('subscription_plans').select('*').order('price', { ascending: true });
    if (error) throw error;
    return res.json({ plans: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create a subscription plan (platform owner)
// ---------------------------------------------------------------------------

router.post('/plans', authenticate, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    if (!isOwner) return res.status(403).json({ error: 'Forbidden - platform owner required' });

    const payload = planSchema.parse(req.body);
    const { data, error } = await supabase
      .from('subscription_plans')
      .insert({
        name: payload.name,
        description: payload.description,
        price: payload.price,
        currency: payload.currency,
        billing_cycle: payload.billingCycle,
        trial_days: payload.trialDays,
        employee_limit: payload.employeeLimit,
        module_access: payload.moduleAccess,
        is_active: payload.isActive,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: null,
      action: 'subscriptions:plan_create',
      resource: 'subscription_plans',
      resourceId: data.id,
      details: { name: data.name, price: data.price },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ plan: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create plan' });
  }
});

// ---------------------------------------------------------------------------
// List company subscriptions (platform owner sees all)
// ---------------------------------------------------------------------------

router.get('/company-subscriptions', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('company_subscriptions')
      .select(`
        *,
        company:companies(*),
        plan:subscription_plans(*)
      `)
      .order('created_at', { ascending: false });

    if (!isOwner) query = query.eq('company_id', req.companyId);

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ subscriptions: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create / assign a subscription to a company (platform owner)
// ---------------------------------------------------------------------------

router.post('/', authenticate, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    if (!isOwner) return res.status(403).json({ error: 'Forbidden - platform owner required' });

    const { companyId, planId, startDate } = z.object({
      companyId: z.string().uuid(),
      planId: z.string().uuid(),
      startDate: z.string().optional(),
    }).parse(req.body);

    const { data: plan } = await supabase.from('subscription_plans').select('*').eq('id', planId).single();
    if (!plan) return res.status(404).json({ error: 'Plan not found' });

    const start = startDate || new Date().toISOString();
    const trialEnd = plan.trial_days > 0
      ? new Date(Date.now() + plan.trial_days * 86400000).toISOString()
      : null;

    const { data, error } = await supabase
      .from('company_subscriptions')
      .insert({
        company_id: companyId,
        plan_id: planId,
        status: plan.trial_days > 0 ? 'trial' : 'active',
        start_date: start,
        trial_ends_at: trialEnd,
        next_billing_date: trialEnd || new Date(Date.now() + 30 * 86400000).toISOString(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'subscriptions:assign',
      resource: 'company_subscriptions',
      resourceId: data.id,
      details: { planId, status: data.status },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ subscription: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to assign subscription' });
  }
});

// ---------------------------------------------------------------------------
// Platform revenue dashboard
// ---------------------------------------------------------------------------

router.get('/platform-revenue', authenticate, async (_req, res) => {
  try {
    const isOwner = await isPlatformOwner(_req.user.id);
    if (!isOwner) return res.status(403).json({ error: 'Forbidden - platform owner required' });

    const { data: subs } = await supabase.from('company_subscriptions').select('*, plan:subscription_plans(*)');
    const { data: companies } = await supabase.from('companies').select('id, name, status');

    const activeSubs = (subs || []).filter((s) => s.status === 'active' || s.status === 'trial');
    const recurringRevenue = activeSubs.reduce((sum, s) => sum + (s.plan?.price || 0), 0);

    return res.json({
      totalCompanies: (companies || []).length,
      activeSubscriptions: activeSubs.length,
      recurringRevenue,
      subscriptions: subs || [],
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to get platform revenue' });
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
