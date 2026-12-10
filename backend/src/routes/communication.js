import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate, resolveCompany } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'communication' }));

// ---------------------------------------------------------------------------
// Internal messages
// ---------------------------------------------------------------------------

router.get('/messages', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('internal_messages')
      .select(`
        *,
        sender:employees(id, employee_number, first_name, last_name, is_verified),
        recipient:employees(id, employee_number, first_name, last_name, is_verified)
      `)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return res.json({ messages: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/messages', authenticate, requirePermission('communication.messages.send'), async (req, res) => {
  try {
    const payload = z.object({
      recipientId: z.string().uuid(),
      content: z.string().min(1).max(5000),
      conversationId: z.string().uuid().optional().nullable(),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('internal_messages')
      .insert({
        company_id: req.companyId,
        sender_id: req.user.id,
        recipient_id: payload.recipientId,
        content: payload.content,
        conversation_id: payload.conversationId || null,
        read: false,
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'communication:message_send',
      resource: 'internal_messages',
      resourceId: data.id,
      details: { recipientId: payload.recipientId },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ message: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to send message' });
  }
});

// ---------------------------------------------------------------------------
// Department conversations
// ---------------------------------------------------------------------------

router.get('/conversations', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase.from('department_conversations').select('*').order('updated_at', { ascending: false });
    if (error) throw error;
    return res.json({ conversations: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

router.get('/announcements', authenticate, resolveCompany, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('announcements')
      .select(`
        *,
        author:employees(id, employee_number, first_name, last_name, is_verified)
      `)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ announcements: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/announcements', authenticate, requirePermission('communication.announcements.publish'), async (req, res) => {
  try {
    const payload = z.object({
      title: z.string().min(1).max(300),
      content: z.string().min(1).max(10000),
      requiresAcknowledgment: z.boolean().optional().default(false),
      targetDepartmentId: z.string().uuid().optional().nullable(),
      expiresAt: z.string().optional().nullable(),
    }).parse(req.body);

    const { data, error } = await supabase
      .from('announcements')
      .insert({
        company_id: req.companyId,
        author_id: req.user.id,
        title: payload.title,
        content: payload.content,
        requires_acknowledgment: payload.requiresAcknowledgment,
        target_department_id: payload.targetDepartmentId || null,
        expires_at: payload.expiresAt || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: req.companyId,
      action: 'communication:announcement_publish',
      resource: 'announcements',
      resourceId: data.id,
      details: { title: data.title },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.status(201).json({ announcement: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to publish announcement' });
  }
});

// ---------------------------------------------------------------------------
// Acknowledgment of an announcement
// ---------------------------------------------------------------------------

router.post('/announcements/:id/acknowledge', authenticate, async (req, res) => {
  try {
    const { data, error } = await supabase.from('announcement_acknowledgments').upsert({
      announcement_id: req.params.id,
      employee_id: req.user.id,
      acknowledged_at: new Date().toISOString(),
    }, { onConflict: 'announcement_id,employee_id' });

    if (error) throw error;

    return res.json({ acknowledged: true });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to acknowledge announcement' });
  }
});

async function isPlatformOwner(userId) {
  if (!userId) return false;
  const { data } = await supabase.from('employees').select('is_platform_owner').eq('user_id', userId).single();
  return Boolean(data && data.is_platform_owner === true);
}

export default router;
