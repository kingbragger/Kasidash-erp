import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany, requirePlatformOwner } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'employees' }));

const insertEmployeeSchema = z.object({
  employeeNumber: z.string().min(1).max(50).optional(),
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email(),
  phone: z.string().max(50).optional(),
  position: z.string().max(200).optional(),
  departmentId: z.string().uuid().optional().nullable(),
  status: z.enum(['active', 'suspended', 'terminated', 'on_leave']).optional(),
  isVerified: z.boolean().optional(),
  mustChangePassword: z.boolean().optional(),
  role: z.string().max(100).optional(),
});

const updateEmployeeSchema = insertEmployeeSchema.partial();

// ---------------------------------------------------------------------------
// List employees (scoped to company; platform owner sees all)
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('employees')
      .select(`
        *,
        department:departments(id, name),
        roles:employee_roles(role:roles(id, name, level)),
        badges:verification_badges(status, verified_at, badge_type)
      `)
      .order('created_at', { ascending: false });

    if (!isOwner) {
      query = query.eq('company_id', req.companyId);
    }

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ employees: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Get a single employee
// ---------------------------------------------------------------------------

router.get('/:id', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('employees')
      .select(`
        *,
        department:departments(id, name),
        roles:employee_roles(role:roles(id, name, level)),
        badges:verification_badges(status, verified_at, badge_type, verified_by)
      `)
      .eq('id', req.params.id)
      .single();

    if (!isOwner) {
      query = query.eq('company_id', req.companyId);
    }

    const { data, error } = await query;
    if (error || !data) return res.status(404).json({ error: 'Employee not found' });
    return res.json({ employee: data });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create an employee (+ invite via Supabase Auth)
// ---------------------------------------------------------------------------

router.post('/', authenticate, requirePermission('employees.create'), async (req, res) => {
  try {
    const payload = insertEmployeeSchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    // Generate employee number if not provided (KD#### format)
    let employeeNumber = payload.employeeNumber;
    if (!employeeNumber) {
      const { data: last } = await supabase
        .from('employees')
        .select('employee_number')
        .eq('company_id', companyId)
        .order('employee_number', { ascending: false })
        .limit(1)
        .single();
      const nextNum = last && last.employee_number
        ? parseInt(last.employee_number.replace(/^KD/i, ''), 10) + 1
        : 1;
      employeeNumber = `KD${String(nextNum).padStart(4, '0')}`;
    }

    // Check uniqueness of employee number within company
    const { data: existing } = await supabase
      .from('employees')
      .select('id')
      .eq('company_id', companyId)
      .eq('employee_number', employeeNumber)
      .single();
    if (existing) {
      return res.status(409).json({ error: 'Employee number already exists in this company' });
    }

    // Check email uniqueness within company
    const { data: existingEmail } = await supabase
      .from('employees')
      .select('id')
      .eq('company_id', companyId)
      .eq('email', payload.email)
      .single();
    if (existingEmail) {
      return res.status(409).json({ error: 'Email already registered in this company' });
    }

    // Create Supabase Auth user (invitation - email not confirmed yet)
    let authUserId;
    if (supabaseAdmin) {
      const tempPassword = Math.random().toString(36).slice(-12) + 'A1!';
      const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email: payload.email,
        password: tempPassword,
        email_confirm: false,
        user_metadata: {
          full_name: `${payload.firstName} ${payload.lastName}`,
          role: payload.role || 'employee',
        },
      });
      if (createErr) throw createErr;
      authUserId = created.user.id;
    }

    const { data: employee, error: empErr } = await supabase
      .from('employees')
      .insert({
        user_id: authUserId || null,
        company_id: companyId,
        employee_number: employeeNumber,
        first_name: payload.firstName,
        last_name: payload.lastName,
        email: payload.email,
        phone: payload.phone,
        position: payload.position,
        department_id: payload.departmentId || null,
        status: payload.status || 'active',
        is_verified: payload.isVerified === true,
        must_change_password: payload.mustChangePassword === true,
        role: payload.role || 'employee',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (empErr) {
      if (authUserId && supabaseAdmin) {
        await supabaseAdmin.auth.admin.deleteUser(authUserId).catch(() => {});
      }
      throw empErr;
    }

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'employees:create',
      resource: 'employees',
      resourceId: employee.id,
      details: {
        employeeNumber,
        email: payload.email,
        position: payload.position,
      },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ employee });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create employee' });
  }
});

// ---------------------------------------------------------------------------
// Update an employee
// ---------------------------------------------------------------------------

router.put('/:id', authenticate, requirePermission('employees.update'), async (req, res) => {
  try {
    const payload = updateEmployeeSchema.parse(req.body);
    const isOwner = await isPlatformOwner(req.user.id);

    let query = supabase.from('employees').select('id, company_id, is_platform_owner, user_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: fetchErr } = await query;
    if (fetchErr || !existing) return res.status(404).json({ error: 'Employee not found' });

    // Protect the platform owner from being modified by non-owners
    if (existing.is_platform_owner && !isOwner) {
      return res.status(403).json({ error: 'Forbidden - platform owner account cannot be modified' });
    }

    const { data, error } = await supabase
      .from('employees')
      .update({
        ...payload,
        updated_at: new Date().toISOString(),
      })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Employee not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'employees:update',
      resource: 'employees',
      resourceId: data.id,
      details: payload,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ employee: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update employee' });
  }
});

// ---------------------------------------------------------------------------
// Suspend / terminate an employee
// ---------------------------------------------------------------------------

router.patch('/:id/status', authenticate, requirePermission('employees.update'), async (req, res) => {
  try {
    const { status } = z.object({ status: z.enum(['active', 'suspended', 'terminated', 'on_leave']) }).parse(req.body);
    const isOwner = await isPlatformOwner(req.user.id);

    let query = supabase.from('employees').select('id, company_id, is_platform_owner, user_id').eq('id', req.params.id).single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: existing, error: fetchErr } = await query;
    if (fetchErr || !existing) return res.status(404).json({ error: 'Employee not found' });

    if (existing.is_platform_owner && !isOwner) {
      return res.status(403).json({ error: 'Forbidden - platform owner account cannot be modified' });
    }

    const updates = {
      status,
      updated_at: new Date().toISOString(),
    };

    // Auto-revoke verification when suspended or terminated
    if (status === 'suspended' || status === 'terminated') {
      updates.is_verified = false;
      // Revoke badges
      await supabase
        .from('verification_badges')
        .update({ status: 'revoked', updated_at: new Date().toISOString() })
        .eq('employee_id', existing.id)
        .eq('status', 'active');
    }

    const { data, error } = await supabase
      .from('employees')
      .update(updates)
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Employee not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: `employees:${status}`,
      resource: 'employees',
      resourceId: data.id,
      details: { status, autoRevokedVerification: status === 'suspended' || status === 'terminated' },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ employee: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update employee status' });
  }
});

// ---------------------------------------------------------------------------
// Delete an employee (platform owner only)
// ---------------------------------------------------------------------------

router.delete('/:id', authenticate, requirePlatformOwner, async (req, res) => {
  try {
    const { data: existing } = await supabase
      .from('employees')
      .select('id, company_id, is_platform_owner')
      .eq('id', req.params.id)
      .single();
    if (!existing) return res.status(404).json({ error: 'Employee not found' });

    if (existing.is_platform_owner) {
      return res.status(403).json({ error: 'Forbidden - platform owner account cannot be deleted' });
    }

    const { error } = await supabase.from('employees').delete().eq('id', req.params.id);
    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'employees:delete',
      resource: 'employees',
      resourceId: req.params.id,
      details: {},
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Employee deleted' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to delete employee' });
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
