import { supabase } from '../supabase.js';

/**
 * Record an administrative / business action in the audit log.
 * Company-scoped when companyId is provided; platform-level otherwise.
 */
export async function auditLog({
  employeeId,
  companyId,
  action,
  resource,
  resourceId,
  details = {},
  ipAddress,
  userAgent,
}) {
  try {
    await supabase.from('audit_logs').insert({
      employee_id: employeeId || null,
      company_id: companyId || null,
      action,
      resource,
      resource_id: resourceId || null,
      details,
      ip_address: ipAddress || null,
      user_agent: userAgent || null,
      created_at: new Date().toISOString(),
    });
  } catch (err) {
    // Audit logging must never break the primary request
    console.error('[Audit] Failed to write audit log:', err.message);
  }
}

/**
 * Middleware that auto-audits mutating requests (POST/PUT/PATCH/DELETE).
 * It captures the action from the route and the resource from params/body.
 */
export function auditMiddleware(options = {}) {
  return async function auditMiddleware(req, res, next) {
    const originalSend = res.send;
    res.send = function (body) {
      const method = req.method;
      const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);

      if (isMutating && req.user) {
        const action = `${method.toLowerCase()}:${req.route?.path || req.path}`;
        const resourceId = req.params.id || req.body?.id || null;
        const resource = options.resource || req.route?.path || req.path;

        auditLog({
          employeeId: req.user.id,
          companyId: req.companyId || null,
          action,
          resource,
          resourceId,
          details: {
            method,
            path: req.path,
            body: method === 'GET' ? undefined : req.body,
            query: req.query,
            statusCode: res.statusCode,
          },
          ipAddress: req.ip,
          userAgent: req.get('User-Agent'),
        }).catch(() => {});
      }

      return originalSend.call(this, body);
    };
    next();
  };
}

export default { auditLog, auditMiddleware };
