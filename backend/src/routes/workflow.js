import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate } from '../middleware/auth.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'workflow' }));

// ---------------------------------------------------------------------------
// Workflow rules
// ---------------------------------------------------------------------------

router.get('/rules', authenticate, async (_req, res) => {
  try {
    const { data, error } = await supabase.from('workflow_rules').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ rules: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/rules', authenticate, async (req, res) => {
  try {
    const { name, trigger, conditions, actions, companyId } = z.object({
      name: z.string().min(1).max(200),
      trigger: z.string().min(1).max(100),
      conditions: z.record(z.any()).optional().default({}),
      actions: z.record(z.any()).optional().default({}),
      companyId: z.string().uuid(),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('workflow_rules')
      .insert({
        company_id: companyId,
        name,
        trigger,
        conditions,
        actions,
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: _req.user.id,
      companyId,
      action: 'workflow:rule_create',
      resource: 'workflow_rules',
      resourceId: data.id,
      details: { name, trigger },
      ipAddress: _req.ip,
      userAgent: _req.get('User-Agent'),
    });

    return res.status(201).json({ rule: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create workflow rule' });
  }
});

// ---------------------------------------------------------------------------
// Workflow execution log
// ---------------------------------------------------------------------------

router.get('/executions', authenticate, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('workflow_executions')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ executions: data || [] });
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
