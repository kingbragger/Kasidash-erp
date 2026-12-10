import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// List audit logs (scoped to company; platform owner sees all)
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('audit_logs')
      .select(`
        *,
        employee:employees(id, employee_number, first_name, last_name, email)
      `)
      .order('created_at', { ascending: false });

    if (!isOwner) {
      query = query.eq('company_id', req.companyId);
    }

    // Optional filters
    const { action, resource, startDate, endDate, limit } = req.query;
    if (action) query = query.ilike('action', `%${action}%`);
    if (resource) query = query.ilike('resource', `%${resource}%`);
    if (startDate) query = query.gte('created_at', startDate);
    if (endDate) query = query.lte('created_at', endDate);
    if (limit) query = query.limit(parseInt(limit, 10));
    else query = query.limit(100);

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ auditLogs: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Get a single audit log entry
// ---------------------------------------------------------------------------

router.get('/:id', authenticate, resolveCompany, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    let query = supabase
      .from('audit_logs')
      .select('*')
      .eq('id', req.params.id)
      .single();
    if (!isOwner) query = query.eq('company_id', req.companyId);
    const { data, error } = await query;
    if (error || !data) return res.status(404).json({ error: 'Audit log entry not found' });
    return res.json({ auditLog: data });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Platform owner: export audit logs (CSV)
// ---------------------------------------------------------------------------

router.get('/export/csv', authenticate, async (req, res) => {
  try {
    const isOwner = await isPlatformOwner(req.user.id);
    if (!isOwner) return res.status(403).json({ error: 'Forbidden - platform owner required' });

    const { data, error } = await supabase
      .from('audit_logs')
      .select(`
        id, action, resource, resource_id, details, ip_address, created_at,
        employee:employees(employee_number, first_name, last_name, email),
        company:companies(name)
      `)
      .order('created_at', { ascending: false });

    if (error) throw error;

    const rows = (data || []).map((log) => {
      const emp = log.employee || {};
      return [
        log.id,
        log.created_at,
        log.action,
        log.resource,
        log.resource_id,
        emp.employee_number || '',
        `${emp.first_name || ''} ${emp.last_name || ''}`.trim(),
        emp.email || '',
        log.company ? log.company.name : '',
        JSON.stringify(log.details || {}),
        log.ip_address || '',
      ];
    });

    const header = ['id','created_at','action','resource','resource_id','employee_number','employee_name','employee_email','company','details','ip_address'];
    const csv = [header.join(','), ...rows.map(r => r.map(v => `"${String(v || '').replace(/"/g, '""')}"`).join(','))].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="audit-logs.csv"');
    return res.send(csv);
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to export audit logs' });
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
