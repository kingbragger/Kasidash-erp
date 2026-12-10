import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'hr' }));

// ---------------------------------------------------------------------------
// Employee onboarding checklist
// ---------------------------------------------------------------------------

router.get('/onboarding/:employeeId', authenticate, resolveCompany, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('onboarding_checklists')
      .select('*')
      .eq('employee_id', req.params.employeeId)
      .order('order_index', { ascending: true });
    if (error) throw error;
    return res.json({ onboarding: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/onboarding', authenticate, requirePermission('hr.onboarding.manage'), async (req, res) => {
  try {
    const { employeeId, items } = z.object({
      employeeId: z.string().uuid(),
      items: z.array(z.object({
        title: z.string().min(1).max(200),
        description: z.string().max(1000).optional(),
        orderIndex: z.number().int().optional().default(0),
        required: z.boolean().optional().default(true),
      })),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('onboarding_checklists')
      .insert(
        items.map((it) => ({
          employee_id: employeeId,
          title: it.title,
          description: it.description || null,
          order_index: it.orderIndex,
          required: it.required,
          completed: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }))
      )
      .select();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'hr:onboarding_create',
      resource: 'onboarding_checklists',
      resourceId: null,
      details: { employeeId, itemCount: items.length },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ onboarding: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create onboarding checklist' });
  }
});

// ---------------------------------------------------------------------------
// Employee documents (HR)
// ---------------------------------------------------------------------------

router.get('/documents', authenticate, resolveCompany, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('employee_documents')
      .select(`
        *,
        employee:employees(id, employee_number, first_name, last_name)
      `)
      .order('uploaded_at', { ascending: false });
    if (error) throw error;
    return res.json({ documents: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Leave applications
// ---------------------------------------------------------------------------

router.get('/leave', authenticate, resolveCompany, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('leave_applications')
      .select(`
        *,
        employee:employees(id, employee_number, first_name, last_name)
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ leave: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

const leaveSchema = z.object({
  employeeId: z.string().uuid(),
  leaveType: z.string().max(50),
  startDate: z.string(),
  endDate: z.string(),
  reason: z.string().max(1000).optional(),
});

router.post('/leave', authenticate, requirePermission('hr.leave.manage'), async (req, res) => {
  try {
    const payload = leaveSchema.parse(req.body);
    const { data, error } = await supabase
      .from('leave_applications')
      .insert({
        employee_id: payload.employeeId,
        leave_type: payload.leaveType,
        start_date: payload.startDate,
        end_date: payload.endDate,
        reason: payload.reason || null,
        status: 'pending',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'hr:leave_create',
      resource: 'leave_applications',
      resourceId: data.id,
      details: { employeeId: payload.employeeId, leaveType: payload.leaveType },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ leave: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create leave application' });
  }
});

// ---------------------------------------------------------------------------
// Disciplinary records
// ---------------------------------------------------------------------------

router.get('/disciplinary', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('disciplinary_records')
      .select(`
        *,
        employee:employees(id, employee_number, first_name, last_name)
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ disciplinary: data || [] });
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
