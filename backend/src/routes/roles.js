import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'roles' }));

const insertRoleSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  level: z.number().int().min(0).max(100).optional().default(0),
  isSystem: z.boolean().optional().default(false),
});

const updateRoleSchema = insertRoleSchema.partial();

// ---------------------------------------------------------------------------
// List roles (scoped to company)
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('roles').select('*').order('level', { ascending: true });
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data, error } = await query;
    if (error) throw error;
    return res.json({ roles: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Get a role with its permissions
// ---------------------------------------------------------------------------

router.get('/:id', authenticate, resolveCompany, async (req, res) => {
  try {
    const { data: role, error } = await supabase
      .from('roles')
      .select('*')
      .eq('id', req.params.id)
      .single();
    if (error || !role) return res.status(404).json({ error: 'Role not found' });

    const isOwner = await isPlatformOwner(req.user.id);
    if (!isOwner && role.company_id !== req.companyId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { data: rolePerms } = await supabase
      .from('role_permissions')
      .select('permission_id, permissions(codename, resource, action, description)')
      .eq('role_id', role.id);

    return res.json({ role, permissions: rolePerms || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create a role
// ---------------------------------------------------------------------------

router.post('/', authenticate, requirePermission('roles.create'), async (req, res) => {
  try {
    const payload = insertRoleSchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    const { data, error } = await supabase
      .from('roles')
      .insert({
        name: payload.name,
        description: payload.description,
        level: payload.level,
        is_system: payload.isSystem,
        company_id: companyId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'roles:create',
      resource: 'roles',
      resourceId: data.id,
      details: { name: data.name },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ role: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create role' });
  }
});

// ---------------------------------------------------------------------------
// Update a role
// ---------------------------------------------------------------------------

router.put('/:id', authenticate, requirePermission('roles.update'), async (req, res) => {
  try {
    const payload = updateRoleSchema.parse(req.body);
    const { data: existing } = await supabase
      .from('roles')
      .select('id, company_id, is_system')
      .eq('id', req.params.id)
      .single();
    if (!existing) return res.status(404).json({ error: 'Role not found' });

    const isOwner = await isPlatformOwner(req.user.id);
    if (!isOwner && existing.company_id !== req.companyId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (existing.is_system && !isOwner) {
      return res.status(403).json({ error: 'Forbidden - system roles cannot be modified' });
    }

    const { data, error } = await supabase
      .from('roles')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Role not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'roles:update',
      resource: 'roles',
      resourceId: data.id,
      details: payload,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ role: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update role' });
  }
});

// ---------------------------------------------------------------------------
// Delete a role
// ---------------------------------------------------------------------------

router.delete('/:id', authenticate, requirePermission('roles.delete'), async (req, res) => {
  try {
    const { data: existing } = await supabase
      .from('roles')
      .select('id, company_id, is_system')
      .eq('id', req.params.id)
      .single();
    if (!existing) return res.status(404).json({ error: 'Role not found' });

    const isOwner = await isPlatformOwner(req.user.id);
    if (!isOwner && existing.company_id !== req.companyId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (existing.is_system) {
      return res.status(403).json({ error: 'Forbidden - system roles cannot be deleted' });
    }

    const { error } = await supabase.from('roles').delete().eq('id', req.params.id);
    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'roles:delete',
      resource: 'roles',
      resourceId: req.params.id,
      details: {},
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Role deleted' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to delete role' });
  }
});

// ---------------------------------------------------------------------------
// Assign permissions to a role
// ---------------------------------------------------------------------------

router.post('/:id/permissions', authenticate, requirePermission('roles.update'), async (req, res) => {
  try {
    const { permissionIds } = z.object({ permissionIds: z.array(z.string().uuid()) }).parse(req.body);
    const { data: role } = await supabase
      .from('roles')
      .select('id, company_id')
      .eq('id', req.params.id)
      .single();
    if (!role) return res.status(404).json({ error: 'Role not found' });

    const isOwner = await isPlatformOwner(req.user.id);
    if (!isOwner && role.company_id !== req.companyId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Replace role permissions
    await supabase.from('role_permissions').delete().eq('role_id', role.id);

    if (permissionIds.length > 0) {
      await supabase.from('role_permissions').insert(
        permissionIds.map((pid) => ({
          role_id: role.id,
          permission_id: pid,
          created_at: new Date().toISOString(),
        }))
      );
    }

    await auditLog({
      employeeId: req.user.id,
      companyId: role.company_id,
      action: 'roles:assign_permissions',
      resource: 'roles',
      resourceId: role.id,
      details: { permissionIds },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Role permissions updated' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update role permissions' });
  }
});

// ---------------------------------------------------------------------------
// Assign a role to an employee
// ---------------------------------------------------------------------------

router.post('/:id/assign', authenticate, requirePermission('employees.update'), async (req, res) => {
  try {
    const { employeeId } = z.object({ employeeId: z.string().uuid() }).parse(req.body);
    const roleId = req.params.id;

    const { data: role } = await supabase
      .from('roles')
      .select('id, company_id')
      .eq('id', roleId)
      .single();
    if (!role) return res.status(404).json({ error: 'Role not found' });

    const isOwner = await isPlatformOwner(req.user.id);
    if (!isOwner && role.company_id !== req.companyId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { data: employee } = await supabase
      .from('employees')
      .select('id, company_id, is_platform_owner')
      .eq('id', employeeId)
      .single();
    if (!employee) return res.status(404).json({ error: 'Employee not found' });
    if (!isOwner && employee.company_id !== req.companyId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (employee.is_platform_owner && !isOwner) {
      return res.status(403).json({ error: 'Forbidden - platform owner role cannot be changed' });
    }

    // Upsert the employee-role assignment
    await supabase.from('employee_roles').upsert({
      employee_id: employeeId,
      role_id: roleId,
      assigned_by: req.user.id,
      assigned_at: new Date().toISOString(),
    }, { onConflict: 'employee_id,role_id' });

    await auditLog({
      employeeId: req.user.id,
      companyId: employee.company_id,
      action: 'employees:assign_role',
      resource: 'employees',
      resourceId: employeeId,
      details: { roleId },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Role assigned to employee' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to assign role' });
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
