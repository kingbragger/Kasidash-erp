import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'departments' }));

const insertDeptSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  headEmployeeId: z.string().uuid().optional().nullable(),
});

// ---------------------------------------------------------------------------
// List departments (scoped to company)
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase.from('departments').select('*').order('name', { ascending: true });
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data, error } = await query;
    if (error) throw error;
    return res.json({ departments: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Create a department
// ---------------------------------------------------------------------------

router.post('/', authenticate, requirePermission('departments.create'), async (req, res) => {
  try {
    const payload = insertDeptSchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    const { data, error } = await supabase
      .from('departments')
      .insert({
        name: payload.name,
        description: payload.description,
        head_employee_id: payload.headEmployeeId,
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
      action: 'departments:create',
      resource: 'departments',
      resourceId: data.id,
      details: { name: data.name },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ department: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create department' });
  }
});

// ---------------------------------------------------------------------------
// Update a department
// ---------------------------------------------------------------------------

router.put('/:id', authenticate, requirePermission('departments.update'), async (req, res) => {
  try {
    const payload = insertDeptSchema.partial().parse(req.body);
    const { data: existing } = await supabase
      .from('departments')
      .select('id, company_id')
      .eq('id', req.params.id)
      .single();
    if (!existing) return res.status(404).json({ error: 'Department not found' });

    const isOwner = await isPlatformOwner(req.user.id);
    if (!isOwner && existing.company_id !== req.companyId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { data, error } = await supabase
      .from('departments')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Department not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'departments:update',
      resource: 'departments',
      resourceId: data.id,
      details: payload,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ department: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update department' });
  }
});

// ---------------------------------------------------------------------------
// Delete a department
// ---------------------------------------------------------------------------

router.delete('/:id', authenticate, requirePermission('departments.delete'), async (req, res) => {
  try {
    const { data: existing } = await supabase
      .from('departments')
      .select('id, company_id')
      .eq('id', req.params.id)
      .single();
    if (!existing) return res.status(404).json({ error: 'Department not found' });

    const isOwner = await isPlatformOwner(req.user.id);
    if (!isOwner && existing.company_id !== req.companyId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { error } = await supabase.from('departments').delete().eq('id', req.params.id);
    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'departments:delete',
      resource: 'departments',
      resourceId: req.params.id,
      details: {},
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Department deleted' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to delete department' });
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
