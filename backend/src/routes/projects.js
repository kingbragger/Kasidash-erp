import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'projects' }));

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('projects')
      .select(`
        *,
        customer:customers(id, company_name, first_name, last_name),
        manager:employees(id, employee_number, first_name, last_name)
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ projects: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/', authenticate, requirePermission('projects.create'), async (req, res) => {
  try {
    const payload = z.object({
      name: z.string().min(1).max(200),
      description: z.string().max(2000).optional().nullable(),
      customerId: z.string().uuid().optional().nullable(),
      managerId: z.string().uuid().optional().nullable(),
      startDate: z.string().optional().nullable(),
      endDate: z.string().optional().nullable(),
      budget: z.number().min(0).optional().nullable(),
      status: z.enum(['planning', 'active', 'on_hold', 'completed', 'cancelled']).default('planning'),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('projects')
      .insert({
        company_id: req.companyId,
        name: payload.name,
        description: payload.description,
        customer_id: payload.customerId,
        manager_id: payload.managerId,
        start_date: payload.startDate || null,
        end_date: payload.endDate || null,
        budget: payload.budget || null,
        status: payload.status,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'projects:create',
      resource: 'projects',
      resourceId: data.id,
      details: { name: data.name },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ project: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create project' });
  }
});

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

router.get('/tasks', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_tasks')
      .select(`
        *,
        project:projects(id, name),
        assignee:employees(id, employee_number, first_name, last_name)
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ tasks: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/tasks', authenticate, requirePermission('projects.create'), async (req, res) => {
  try {
    const payload = z.object({
      projectId: z.string().uuid(),
      title: z.string().min(1).max(200),
      description: z.string().max(2000).optional().nullable(),
      assigneeId: z.string().uuid().optional().nullable(),
      dueDate: z.string().optional().nullable(),
      status: z.enum(['todo', 'in_progress', 'review', 'done', 'blocked']).default('todo'),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('project_tasks')
      .insert({
        project_id: payload.projectId,
        title: payload.title,
        description: payload.description || null,
        assignee_id: payload.assigneeId || null,
        due_date: payload.dueDate || null,
        status: payload.status,
        priority: payload.priority,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'projects:task_create',
      resource: 'project_tasks',
      resourceId: data.id,
      details: { projectId: payload.projectId, title: data.title },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ task: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create task' });
  }
});

// ---------------------------------------------------------------------------
// Milestones
// ---------------------------------------------------------------------------

router.get('/milestones', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_milestones')
      .select(`
        *,
        project:projects(id, name)
      `)
      .order('target_date', { ascending: true });
    if (error) throw error;
    return res.json({ milestones: data || [] });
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
