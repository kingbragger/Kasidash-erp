import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';

const router = express.Router();
router.use(auditMiddleware({ resource: 'performance' }));

// ---------------------------------------------------------------------------
// Performance targets
// ---------------------------------------------------------------------------

router.get('/targets', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase.from('performance_targets').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ targets: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/targets', authenticate, requirePermission('performance.targets.manage'), async (req, res) => {
  try {
    const { metric, periodType, targetValue, employeeId, departmentId } = z.object({
      metric: z.string().min(1).max(100),
      periodType: z.enum(['daily', 'weekly', 'monthly']),
      targetValue: z.number().min(0),
      employeeId: z.string().uuid().optional().nullable(),
      departmentId: z.string().uuid().optional().nullable(),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('performance_targets')
      .insert({
        company_id: req.companyId,
        metric,
        period_type: periodType,
        target_value: targetValue,
        employee_id: employeeId || null,
        department_id: departmentId || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'performance:target_create',
      resource: 'performance_targets',
      resourceId: data.id,
      details: { metric, targetValue },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ target: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create target' });
  }
});

// ---------------------------------------------------------------------------
// Employee activity records (login, tasks, messages, sales, etc.)
// ---------------------------------------------------------------------------

router.get('/activity', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('employee_activity')
      .select(`
        *,
        employee:employees(id, employee_number, first_name, last_name, is_verified)
      `)
      .order('recorded_at', { ascending: false });
    if (error) throw error;
    return res.json({ activity: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/activity', authenticate, async (req, res) => {
  try {
    const { employeeId, activityType, metadata, recordedAt } = z.object({
      employeeId: z.string().uuid(),
      activityType: z.string().min(1).max(100),
      metadata: z.record(z.any()).optional().default({}),
      recordedAt: z.string().optional(),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('employee_activity')
      .insert({
        company_id: req.companyId,
        employee_id: employeeId,
        activity_type: activityType,
        metadata,
        recorded_at: recordedAt || new Date().toISOString(),
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;
    return res.status(201).json({ activity: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to record activity' });
  }
});

// ---------------------------------------------------------------------------
// Performance dashboard data (aggregated)
// ---------------------------------------------------------------------------

router.get('/dashboard', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data: activity } = await supabase.from('employee_activity').select('employee_id, activity_type, metadata, recorded_at');
    const { data: employees } = await supabase.from('employees').select('id, employee_number, first_name, last_name, is_verified');

    const byEmployee = {};
    for (const emp of (employees || [])) {
      byEmployee[emp.id] = { ...emp, activities: [], counts: {} };
    }
    for (const act of (activity || [])) {
      const emp = byEmployee[act.employee_id];
      if (emp) {
        emp.activities.push(act);
        emp.counts[act.activity_type] = (emp.counts[act.activity_type] || 0) + 1;
      }
    }

    return res.json({ performance: Object.values(byEmployee) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to build performance dashboard' });
  }
});

async function isPlatformOwner(userId) {
  if (!userId) return false;
  const { data } = await supabase.from('employees').select('is_platform_owner').eq('user_id', userId).single();
  return Boolean(data && data.is_platform_owner === true);
}

export default router;
