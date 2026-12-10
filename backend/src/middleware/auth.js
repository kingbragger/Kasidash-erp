import { supabase, supabaseAdmin } from '../supabase.js';

/**
 * Verify a Supabase JWT access token and return the authenticated user.
 * Expects Authorization: Bearer <token>
 */
export async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized - missing or invalid token' });
  }

  const token = authHeader.slice(7);

  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      return res.status(401).json({ error: 'Unauthorized - invalid or expired token' });
    }

    req.user = data.user;
    req.accessToken = token;

    // Resolve company context for all authenticated requests (X-Company-Id header
    // takes priority; otherwise derive from the user's primary company membership).
    let companyId = req.headers['x-company-id'];
    let employeeId = null;
    if (!companyId) {
      const { data: membership } = await supabase
        .from('employee_company_memberships')
        .select('company_id')
        .eq('employee_id', req.user.id)
        .eq('is_primary', true)
        .single();
      if (membership) companyId = membership.company_id;
    }
    // Resolve the employee primary key (used for created_by / updated_by fields)
    const { data: empRecord } = await supabase
      .from('employees')
      .select('id')
      .eq('user_id', req.user.id)
      .single();
    if (empRecord) employeeId = empRecord.id;
    if (companyId) {
      const { data: company } = await supabase
        .from('companies')
        .select('*')
        .eq('id', companyId)
        .single();
      req.companyId = companyId;
      req.company = company || null;
    }
    req.employeeId = employeeId;

    next();
  } catch (err) {
    return res.status(401).json({ error: 'Unauthorized - token verification failed' });
  }
}

/**
 * Optional authentication - populates req.user when a valid token is present,
 * but does not require one. Used for public endpoints that benefit from context.
 */
export async function optionalAuthenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }

  const token = authHeader.slice(7);
  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (!error && data.user) {
      req.user = data.user;
      req.accessToken = token;
    }
  } catch (_err) {
    // ignore - treat as unauthenticated
  }
  next();
}

/**
 * Resolve the company context for the request.
 * Priority: X-Company-Id header > user's primary company membership.
 * Attaches req.companyId and req.company (full record).
 */
export async function resolveCompany(req, res, next) {
  let companyId = req.headers['x-company-id'];

  if (!companyId && req.user) {
    const { data: membership } = await supabase
      .from('employee_company_memberships')
      .select('company_id')
      .eq('employee_id', req.user.id)
      .eq('is_primary', true)
      .single();
    if (membership) companyId = membership.company_id;
  }

  if (companyId) {
    const { data: company } = await supabase
      .from('companies')
      .select('*')
      .eq('id', companyId)
      .single();
    req.companyId = companyId;
    req.company = company || null;
  }

  next();
}

/**
 * Check that the requesting user is the platform owner (CTO).
 * The platform owner is the employee linked to cto@kasidash.co.za with role
 * 'platform_owner' OR any employee with the platform_owner role flag.
 */
export async function requirePlatformOwner(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { data: employee } = await supabase
    .from('employees')
    .select('id, user_id, is_platform_owner, status')
    .eq('user_id', req.user.id)
    .single();

  if (!employee || employee.is_platform_owner !== true || employee.status !== 'active') {
    return res.status(403).json({ error: 'Forbidden - platform owner access required' });
  }

  req.employee = employee;
  next();
}

export default { authenticate, optionalAuthenticate, resolveCompany, requirePlatformOwner };
