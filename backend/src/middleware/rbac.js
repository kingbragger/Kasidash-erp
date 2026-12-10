import { supabase } from '../supabase.js';

const PERMISSION_CACHE = new Map();

/**
 * Load all permissions keyed by codename.
 */
async function loadPermissions() {
  if (PERMISSION_CACHE.size > 0) return PERMISSION_CACHE;
  const { data } = await supabase.from('permissions').select('id, codename, resource, action');
  (data || []).forEach((p) => PERMISSION_CACHE.set(p.codename, p));
  return PERMISSION_CACHE;
}

/**
 * Get the permission IDs required for a set of codenames.
 */
async function getPermissionIds(codenames) {
  const perms = await loadPermissions();
  const ids = new Set();
  for (const code of codenames) {
    const p = perms.get(code);
    if (p) ids.add(p.id);
  }
  return ids;
}

/**
 * Check whether a user has all the given permissions within a company.
 */
export async function hasPermissions(userId, companyId, codenames) {
  if (!userId || !companyId || codenames.length === 0) return false;

  const { data: employee } = await supabase
    .from('employees')
    .select('id')
    .eq('user_id', userId)
    .eq('company_id', companyId)
    .single();
  if (!employee) return false;

  const requiredIds = await getPermissionIds(codenames);
  if (requiredIds.size === 0) return false;

  // Platform owners have all permissions
  const { data: emp } = await supabase
    .from('employees')
    .select('is_platform_owner')
    .eq('id', employee.id)
    .single();
  if (emp && emp.is_platform_owner) return true;

  // Collect permission IDs from the employee's roles
  const { data: rolePerms } = await supabase
    .from('employee_role_permissions')
    .select('permission_id')
    .eq('employee_id', employee.id);

  const granted = new Set((rolePerms || []).map((rp) => rp.permission_id));
  for (const id of requiredIds) {
    if (!granted.has(id)) return false;
  }
  return true;
}

/**
 * Middleware factory: require one or more permission codenames.
 * Usage: router.post('/', authenticate, requirePermission('invoices.create'), handler)
 */
export function requirePermission(...codenames) {
  return async function requirePermissionMiddleware(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const companyId = req.companyId;
    if (!companyId) {
      return res.status(400).json({ error: 'Company context required' });
    }

    const ok = await hasPermissions(req.user.id, companyId, codenames);
    if (!ok) {
      return res.status(403).json({ error: 'Forbidden - insufficient permissions' });
    }
    next();
  };
}

/**
 * Middleware factory: require the user to be a platform owner.
 */
export function requirePlatformOwner() {
  return async function requirePlatformOwnerMiddleware(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { data: employee } = await supabase
      .from('employees')
      .select('is_platform_owner, status')
      .eq('user_id', req.user.id)
      .single();

    if (!employee || employee.is_platform_owner !== true || employee.status !== 'active') {
      return res.status(403).json({ error: 'Forbidden - platform owner access required' });
    }

    req.employee = employee;
    next();
  };
}

export default { hasPermissions, requirePermission, requirePlatformOwner };
