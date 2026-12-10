import express from 'express';
import { supabase, supabaseAdmin } from '../supabase.js';
import { authenticate, resolveCompany, requirePlatformOwner } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isPlatformOwnerEmail(email) {
  return String(email || '').toLowerCase() === 'cto@kasidash.co.za';
}

function isCtodomain(email) {
  return String(email || '').toLowerCase().endsWith('@kasidash.co.za');
}

// ---------------------------------------------------------------------------
// Platform setup: create the CTO administrator account
// POST /api/auth/setup/admin
// Requires INITIAL_ADMIN_PASSWORD env var and Supabase service role key.
// ---------------------------------------------------------------------------

const setupAdminSchema = z.object({
  email: z.string().email().default('cto@kasidash.co.za'),
  password: z.string().min(8).optional(),
  fullName: z.string().default('Henry Ndlovu'),
});

router.post('/setup/admin', async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(500).json({ error: 'Supabase service role key not configured' });
    }

    const initPassword = process.env.INITIAL_ADMIN_PASSWORD;
    if (!initPassword) {
      return res.status(400).json({
        error: 'INITIAL_ADMIN_PASSWORD environment variable is not set',
        hint: 'Set INITIAL_ADMIN_PASSWORD in your .env file before running setup.',
      });
    }

    const { email, fullName } = setupAdminSchema.parse(req.body);
    const password = req.body.password || initPassword;

    const defaultEmail = email || 'cto@kasidash.co.za';

    // 1. Create the auth user via Supabase Admin API (bypasses email confirmation)
    const { data: createdUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: defaultEmail,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName || 'Henry Ndlovu',
        role: 'platform_owner',
        position: 'Founder, Chief Executive Officer and Chief Technology Officer',
      },
    });

    if (createError) {
      // If user already exists, update their password instead
      if (createError.message.includes('already registered')) {
        const { data: existing, error: updErr } = await supabaseAdmin.auth.admin.updateUserById(
          (createError.message.match(/user "([^"]+)"/) || [])[1] || '',
          { password, email_confirm: true }
        );
        if (updErr) throw updErr;
        const { data: gu } = await supabaseAdmin.auth.admin.listUsers();
        const found = gu.users.find((u) => u.email === defaultEmail);
        if (!found) throw new Error('Could not locate existing admin user');
        createdUser.user = found;
      } else {
        throw createError;
      }
    }

    const authUserId = createdUser.user.id;

    // 2. Ensure the default company exists (KasiDash & BuildForge (Pty) Ltd)
    const { data: defaultCompany } = await supabaseAdmin
      .from('companies')
      .select('id')
      .eq('name', "KasiDash & BuildForge (Pty) Ltd")
      .single();

    let companyId;
    if (defaultCompany) {
      companyId = defaultCompany.id;
    } else {
      const { data: newCo, error: coErr } = await supabaseAdmin
        .from('companies')
        .insert({
          name: "KasiDash & BuildForge (Pty) Ltd",
          trading_name: 'KasiDash',
          registration_number: 'KP-2024-0001',
          tax_number: 'ZAPENDING',
          industry: 'Information Technology',
          country: 'South Africa',
          currency: 'ZAR',
          timezone: 'Africa/Johannesburg',
          status: 'active',
          plan: 'enterprise',
          subscription_status: 'active',
          settings: {
            branding: {
              primaryColor: '#2563eb',
              logoUrl: null,
            },
            modules: {
              crm: true,
              whatsapp: true,
              finance: true,
              hr: true,
              payroll: true,
              inventory: true,
              procurement: true,
              manufacturing: true,
              projects: true,
              support: true,
              documents: true,
              ai: true,
            },
          },
        })
        .select('id')
        .single();
      if (coErr) throw coErr;
      companyId = newCo.id;
    }

    // 3. Create the employee record linked to the auth user
    const employeeNumber = 'KD0001';
    const { data: employee, error: empErr } = await supabaseAdmin
      .from('employees')
      .insert({
        user_id: authUserId,
        company_id: companyId,
        employee_number: employeeNumber,
        first_name: 'Henry',
        last_name: 'Ndlovu',
        email: defaultEmail,
        position: 'Founder, Chief Executive Officer and Chief Technology Officer',
        role: 'platform_owner',
        department_id: null,
        status: 'active',
        is_verified: true,
        verification_status: 'verified',
        is_platform_owner: true,
        must_change_password: true,
        mfa_enabled: false,
        verification_date: new Date().toISOString(),
        verified_by: authUserId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (empErr) {
      // Rollback auth user if employee creation fails
      await supabaseAdmin.auth.admin.deleteUser(authUserId).catch(() => {});
      throw empErr;
    }

    // 4. Grant the platform_owner role (all permissions)
    const { data: role } = await supabaseAdmin
      .from('roles')
      .select('id')
      .eq('name', 'Platform Owner')
      .eq('company_id', companyId)
      .single();

    if (role) {
      await supabaseAdmin.from('employee_roles').insert({
        employee_id: employee.id,
        role_id: role.id,
        assigned_by: authUserId,
        assigned_at: new Date().toISOString(),
      });
    }

    // 5. Grant the verification badge
    await supabaseAdmin.from('verification_badges').insert({
      employee_id: employee.id,
      company_id: companyId,
      badge_type: 'employee',
      status: 'active',
      verified_at: new Date().toISOString(),
      verified_by: authUserId,
      created_at: new Date().toISOString(),
    });

    // 6. Audit log
    await auditLog({
      employeeId: authUserId,
      companyId,
      action: 'setup:create_platform_owner',
      resource: 'employees',
      resourceId: employee.id,
      details: {
        email: defaultEmail,
        fullName: fullName || 'Henry Ndlovu',
        position: 'Founder, Chief Executive Officer and Chief Technology Officer',
        employeeNumber,
      },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({
      message: 'Platform owner account created successfully',
      employee: {
        id: employee.id,
        employeeNumber: employee.employee_number,
        fullName: `${employee.first_name} ${employee.last_name}`,
        email: employee.email,
        position: employee.position,
        role: employee.role,
        status: employee.status,
        isVerified: employee.is_verified,
        isPlatformOwner: employee.is_platform_owner,
        mustChangePassword: employee.must_change_password,
      },
      companyId,
      warning: 'Require password change on next login. Configure MFA for this account.',
    });
  } catch (err) {
    console.error('[Setup Admin] Error:', err.message);
    return res.status(500).json({ error: err.message || 'Failed to create platform owner account' });
  }
});

// ---------------------------------------------------------------------------
// Login (delegated to Supabase Auth on the frontend; this endpoint returns
// the user's profile + company context after a successful client-side login)
// ---------------------------------------------------------------------------

router.post('/me', authenticate, async (req, res) => {
  try {
    const { data: employee } = await supabase
      .from('employees')
      .select(`
        *,
        company:companies(id, name, trading_name, logo_url, plan, status, settings),
        department:departments(id, name)
      `)
      .eq('user_id', req.user.id)
      .single();

    if (!employee) {
      return res.status(404).json({ error: 'Employee profile not found' });
    }

    // Determine company context
    let companyId = employee.company_id;
    if (req.headers['x-company-id']) {
      companyId = String(req.headers['x-company-id']);
    }

    const { data: company } = await supabase
      .from('companies')
      .select('*')
      .eq('id', companyId)
      .single();

    // Check password change requirement
    const mustChangePassword = employee.must_change_password === true;

    return res.json({
      user: req.user,
      employee,
      company,
      companyId,
      mustChangePassword,
      isPlatformOwner: employee.is_platform_owner === true,
      permissions: employee.permissions || [],
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Change password (required after initial login)
// ---------------------------------------------------------------------------

router.post('/change-password', authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters' });
    }

    const { data: employee } = await supabase
      .from('employees')
      .select('must_change_password, user_id')
      .eq('user_id', req.user.id)
      .single();

    if (!employee) {
      return res.status(404).json({ error: 'Employee not found' });
    }

    // Update password in Supabase Auth
    const { error: updateError } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (updateError) throw updateError;

    // Clear the must-change-password flag
    await supabase
      .from('employees')
      .update({ must_change_password: false, updated_at: new Date().toISOString() })
      .eq('user_id', req.user.id);

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId || null,
      action: 'auth:change_password',
      resource: 'employees',
      resourceId: req.user.id,
      details: { reason: employee.must_change_password ? 'initial_login' : 'user_initiated' },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ message: 'Password changed successfully' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to change password' });
  }
});

// ---------------------------------------------------------------------------
// Logout
// ---------------------------------------------------------------------------

router.post('/logout', authenticate, async (req, res) => {
  try {
    await supabase.auth.signOut();
    return res.json({ message: 'Logged out successfully' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Password reset request (email-based via Supabase)
// ---------------------------------------------------------------------------

router.post('/forgot-password', async (req, res) => {
  try {
    const { email } = req.body || {};
    if (!email) return res.status(400).json({ error: 'Email is required' });

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${process.env.FRONTEND_URL}/auth/reset-password`,
    });

    // Always return success to avoid email enumeration
    if (error) console.error('[Forgot password]', error.message);
    return res.json({ message: 'If an account exists, a reset link has been sent.' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Platform owner: list all companies (super admin)
// ---------------------------------------------------------------------------

router.get('/platform/companies', authenticate, requirePlatformOwner, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('companies')
      .select('*, employee_count:employees(count)')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ companies: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
