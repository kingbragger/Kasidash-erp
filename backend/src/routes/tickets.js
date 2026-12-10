import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'tickets' }));

// ---------------------------------------------------------------------------
// Support tickets
// ---------------------------------------------------------------------------

router.get('/', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('support_tickets')
      .select(`
        *,
        customer:customers(id, company_name, first_name, last_name, email),
        assignee:employees(id, employee_number, first_name, last_name),
        department:departments(id, name)
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ tickets: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/', authenticate, requirePermission('tickets.create'), async (req, res) => {
  try {
    const payload = z.object({
      customerId: z.string().uuid(),
      subject: z.string().min(1).max(300),
      description: z.string().min(1).max(5000),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
      departmentId: z.string().uuid().optional().nullable(),
      assigneeId: z.string().uuid().optional().nullable(),
      source: z.enum(['whatsapp', 'email', 'phone', 'portal', 'manual']).default('manual'),
    }).parse(req.body);

    // Auto ticket number
    const { data: last } = await supabase.from('support_tickets').select('ticket_number').eq('company_id', req.companyId).order('ticket_number', { ascending: false }).limit(1).single();
    let next = 1;
    if (last && last.ticket_number) {
      const m = last.ticket_number.match(/TK-(\d+)/);
      if (m) next = parseInt(m[1], 10) + 1;
    }
    const ticketNumber = `TK-${String(next).padStart(6, '0')}`;

    const { data, error } = await supabase
      .from('support_tickets')
      .insert({
        company_id: req.companyId,
        ticket_number: ticketNumber,
        customer_id: payload.customerId,
        subject: payload.subject,
        description: payload.description,
        status: 'open',
        priority: payload.priority,
        department_id: payload.departmentId || null,
        assignee_id: payload.assigneeId || null,
        source: payload.source,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'tickets:create',
      resource: 'support_tickets',
      resourceId: data.id,
      details: { ticketNumber, subject: data.subject, priority: data.priority },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ ticket: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create ticket' });
  }
});

// ---------------------------------------------------------------------------
// Ticket updates (status, assignment, internal notes)
// ---------------------------------------------------------------------------

router.patch('/:id', authenticate, requirePermission('tickets.update'), async (req, res) => {
  try {
    const payload = z.object({
      status: z.enum(['open', 'pending', 'in_progress', 'escalated', 'resolved', 'closed']).optional(),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
      assigneeId: z.string().uuid().optional().nullable(),
      departmentId: z.string().uuid().optional().nullable(),
    }).parse(req.body);

    const { data: existing } = await supabase.from('support_tickets').select('id, company_id, status').eq('id', req.params.id).single();
    if (!existing) return res.status(404).json({ error: 'Ticket not found' });

    const updates = { ...payload, updated_at: new Date().toISOString() };
    if (payload.status === 'resolved') updates.resolved_at = new Date().toISOString();
    if (payload.status === 'closed') updates.closed_at = new Date().toISOString();

    const { data, error } = await supabase.from('support_tickets').update(updates).eq('id', req.params.id).select().single();
    if (error || !data) return res.status(404).json({ error: 'Ticket not found' });

    await auditLog({
      employeeId: req.user.id,
      companyId: existing.company_id,
      action: 'tickets:update',
      resource: 'support_tickets',
      resourceId: data.id,
      details: payload,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ ticket: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update ticket' });
  }
});

// ---------------------------------------------------------------------------
// Internal notes on tickets
// ---------------------------------------------------------------------------

router.get('/:id/notes', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('ticket_notes')
      .select(`
        *,
        author:employees(id, employee_number, first_name, last_name)
      `)
      .eq('ticket_id', _req.params.id)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return res.json({ notes: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/:id/notes', authenticate, requirePermission('tickets.update'), async (req, res) => {
  try {
    const { content, isPrivate } = z.object({
      content: z.string().min(1).max(5000),
      isPrivate: z.boolean().optional().default(true),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('ticket_notes')
      .insert({
        ticket_id: req.params.id,
        author_id: req.user.id,
        content,
        is_private: isPrivate,
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'tickets:note_create',
      resource: 'ticket_notes',
      resourceId: data.id,
      details: { ticketId: req.params.id, isPrivate },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ note: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create note' });
  }
});

async function isPlatformOwner(userId) {
  if (!userId) return false;
  const { data } = await supabase.from('employees').select('is_platform_owner').eq('user_id', userId).single();
  return Boolean(data && data.is_platform_owner === true);
}

export default router;
