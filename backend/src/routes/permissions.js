import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';

const router = express.Router();
router.use(auditMiddleware({ resource: 'permissions' }));

// ---------------------------------------------------------------------------
// List all permission definitions (system-wide)
// ---------------------------------------------------------------------------

router.get('/', authenticate, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('permissions')
      .select('*')
      .order('resource', { ascending: true })
      .order('action', { ascending: true });
    if (error) throw error;
    return res.json({ permissions: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Get permissions granted to an employee (within company context)
// ---------------------------------------------------------------------------

router.get('/employee/:employeeId', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('employees')
      .select('id, company_id')
      .eq('id', req.params.employeeId)
      .single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: employee, error: e1 } = await query;
    if (e1 || !employee) return res.status(404).json({ error: 'Employee not found' });

    if (employee.is_platform_owner === true) {
      // Platform owner gets all permissions
      const { data: all } = await supabase.from('permissions').select('codename, resource, action');
      return res.json({ employeeId, permissions: all || [], platformOwner: true });
    }

    const { data: rolePerms } = await supabase
      .from('employee_role_permissions')
      .select('permission_id, permissions(codename, resource, action, description)')
      .eq('employee_id', employee.id);

    return res.json({ employeeId, permissions: rolePerms || [], platformOwner: false });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create / update a permission definition (platform owner only)
// ---------------------------------------------------------------------------

router.post('/', authenticate, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    if (!isOwner) return res.status(403).json({ error: 'Forbidden - platform owner required' });

    const { codename, resource, action, description } = req.body || {};
    if (!codename || !resource || !action) {
      return res.status(400).json({ error: 'codename, resource and action are required' });
    }

    const { data, error } = await supabaseAdmin
      .from('permissions')
      .insert({
        codename,
        resource,
        action,
        description: description || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: null,
      action: 'permissions:create',
      resource: 'permissions',
      resourceId: data.id,
      details: { codename, resource, action },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ permission: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create permission' });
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
