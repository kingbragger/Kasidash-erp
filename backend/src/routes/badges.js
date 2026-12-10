import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'verification_badges' }));

const grantSchema = z.object({
  employeeId: z.string().uuid(),
  badgeType: z.enum(['employee', 'company']).default('employee'),
});

// ---------------------------------------------------------------------------
// List verification badges (scoped to company)
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('verification_badges')
      .select(`
        *,
        employee:employees(id, employee_number, first_name, last_name, email, position, status)
      `)
      .order('verified_at', { ascending: false });

    if (!isOwner) query = query.eq('company_id', req.companyId);

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ badges: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Get verification details for an employee (public-safe info)
// ---------------------------------------------------------------------------

router.get('/employee/:employeeId', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('employees')
      .select(`
        id, employee_number, first_name, last_name, email, position,
        department_id, company_id, status, is_verified, verification_date,
        verification_status, verified_by
      `)
      .eq('id', req.params.employeeId)
      .single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data: employee, error } = await query;
    if (error || !employee) return res.status(404).json({ error: 'Employee not found' });

    const { data: badge } = await supabase
      .from('verification_badges')
      .select('*')
      .eq('employee_id', employee.id)
      .eq('status', 'active')
      .single();

    // Department + company names (non-sensitive)
    let departmentName = null;
    let companyName = null;
    if (employee.department_id) {
      const { data: dept } = await supabase.from('departments').select('name').eq('id', employee.department_id).single();
      departmentName = dept ? dept.name : null;
    }
    const { data: company } = await supabase.from('companies').select('name').eq('id', employee.company_id).single();
    companyName = company ? company.name : null;

    return res.json({
      employee: {
        id: employee.id,
        employeeNumber: employee.employee_number,
        fullName: `${employee.first_name} ${employee.last_name}`,
        position: employee.position,
        department: departmentName,
        company: companyName,
        isVerified: employee.is_verified === true,
        verificationStatus: employee.verification_status,
        verificationDate: employee.verification_date,
        badge: badge ? { id: badge.id, badgeType: badge.badge_type, verifiedAt: badge.verified_at } : null,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Grant a verification badge (platform owner or authorized admin)
// ---------------------------------------------------------------------------

router.post('/', authenticate, requirePermission('badges.grant'), async (req, res) => {
  try {
    const payload = grantSchema.parse(req.body);
    const companyId = req.companyId;
    if (!companyId) return res.status(400).json({ error: 'Company context required' });

    const { data: employee } = await supabase
      .from('employees')
      .select('id, company_id, is_verified, is_platform_owner')
      .eq('id', payload.employeeId)
      .single();
    if (!employee) return res.status(404).json({ error: 'Employee not found' });
    if (employee.company_id !== companyId) return res.status(403).json({ error: 'Forbidden' });
    if (employee.is_platform_owner === true) {
      return res.status(403).json({ error: 'Platform owner verification is managed during setup' });
    }

    // Revoke any existing active badge for this employee
    await supabase
      .from('verification_badges')
      .update({ status: 'revoked', updated_at: new Date().toISOString() })
      .eq('employee_id', payload.employeeId)
      .eq('status', 'active');

    const { data: badge, error } = await supabase
      .from('verification_badges')
      .insert({
        employee_id: payload.employeeId,
        company_id: companyId,
        badge_type: payload.badgeType,
        status: 'active',
        verified_at: new Date().toISOString(),
        verified_by: req.user.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    // Mark employee as verified
    await supabase
      .from('employees')
      .update({ is_verified: true, verification_status: 'verified', verification_date: new Date().toISOString() })
      .eq('id', payload.employeeId);

    await auditLog({
      employeeId: req.user.id,
      companyId,
      action: 'badges:grant',
      resource: 'verification_badges',
      resourceId: badge.id,
      details: { employeeId: payload.employeeId, badgeType: payload.badgeType },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ badge });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to grant verification badge' });
  }
});

// ---------------------------------------------------------------------------
// Revoke a verification badge
// ---------------------------------------------------------------------------

router.delete('/:id/revoke', authenticate, requirePermission('badges.revoke'), async (req, res) => {
  try {
    const { data: badge } = await supabase
      .from('verification_badges')
      .select('id, employee_id, company_id, status')
      .eq('id', req.params.id)
      .single();
    if (!badge) return res.status(404).json({ error: 'Badge not found' });

    const isOwner = await isPlatformOwner(req.user.id);
    if (!isOwner && badge.company_id !== req.companyId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { data, error } = await supabase
      .from('verification_badges')
      .update({ status: 'revoked', updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Badge not found' });

    // Unmark employee as verified if no active badges remain
    const { data: remaining } = await supabase
      .from('verification_badges')
      .select('id')
      .eq('employee_id', badge.employee_id)
      .eq('status', 'active')
      .limit(1)
      .single();
    if (!remaining) {
      await supabase
        .from('employees')
        .update({ is_verified: false, verification_status: 'revoked', updated_at: new Date().toISOString() })
        .eq('id', badge.employee_id);
    }

    await auditLog({
      employeeId: req.user.id,
      companyId: badge.company_id,
      action: 'badges:revoke',
      resource: 'verification_badges',
      resourceId: badge.id,
      details: { employeeId: badge.employee_id },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Verification badge revoked' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to revoke verification badge' });
  }
});

// ---------------------------------------------------------------------------
// Public verification lookup (used by the public verification portal)
// Returns only non-sensitive info.
// ---------------------------------------------------------------------------

router.get('/public/verify/:employeeNumber', async (_req, res) => {
  try {
    const { data: employee } = await supabase
      .from('employees')
      .select(`
        employee_number, first_name, last_name, position,
        is_verified, verification_status, verification_date,
        company:companies(name)
      `)
      .eq('employee_number', _req.params.employeeNumber)
      .single();

    if (!employee) {
      return res.status(404).json({ error: 'Employee not found' });
    }

    const { data: badge } = await supabase
      .from('verification_badges')
      .select('badge_type, verified_at, status')
      .eq('employee_id', employee.id)
      .eq('status', 'active')
      .single();

    // Never expose email, phone, salary, or internal IDs publicly
    return res.json({
      verified: employee.is_verified === true && badge?.status === 'active',
      employeeNumber: employee.employee_number,
      fullName: `${employee.first_name} ${employee.last_name}`,
      position: employee.position,
      company: employee.company ? employee.company.name : null,
      verificationDate: employee.verification_date,
      badgeType: badge ? badge.badge_type : null,
      note: 'This is a company internal verification badge, not a Meta or government verification.',
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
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
