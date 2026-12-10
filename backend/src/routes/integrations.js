import express from 'express';
import { supabase } from '../supabase.js';
import { authenticate } from '../middleware/auth.js';
import { auditMiddleware, auditLog } from '../middleware/audit.js';
import { z } from 'zod';

const router = express.Router();
router.use(auditMiddleware({ resource: 'integrations' }));

// ---------------------------------------------------------------------------
// Integration configurations
// ---------------------------------------------------------------------------

router.get('/', authenticate, async (_req, res) => {
  try {
    const { data, error } = await supabase.from('integrations').select('*').order('name', { ascending: true });
    if (error) throw error;
    // Never return secrets/credentials
    const safe = (data || []).map((i) => ({
      id: i.id,
      name: i.name,
      provider: i.provider,
      status: i.status,
      configured: Boolean(i.configuration && Object.keys(i.configuration).length > 0),
      lastTested: i.last_tested_at,
      lastTestResult: i.last_test_result,
      errorMessage: i.error_message || null,
      createdAt: i.created_at,
      updatedAt: i.updated_at,
    }));
    return res.json({ integrations: safe });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/', authenticate, async (req, res) => {
  try {
    const { name, provider, configuration } = z.object({
      name: z.string().min(1).max(200),
      provider: z.string().min(1).max(100),
      configuration: z.record(z.any()).optional().default({}),
    }).parse(req.body);

    // Encrypt sensitive values before storing (here we just store as-is; in production
    // use field-level encryption with ENCRYPTION_KEY)
    const { data, error } = await supabase
      .from('integrations')
      .insert({
        name,
        provider,
        configuration,
        status: 'unconfigured',
        last_tested_at: null,
        last_test_result: null,
        error_message: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: _req.user.id,
      companyId: null,
      action: 'integrations:create',
      resource: 'integrations',
      resourceId: data.id,
      details: { name, provider },
      ipAddress: _req.ip,
      userAgent: _req.get('User-Agent'),
    });

    return res.status(201).json({ integration: { ...safeIntegration(data) } });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create integration' });
  }
});

// ---------------------------------------------------------------------------
// Test an integration connection (never report success unless verified)
// ---------------------------------------------------------------------------

router.post('/:id/test', authenticate, async (req, res) => {
  try {
    const { data: integration } = await supabase.from('integrations').select('*').eq('id', req.params.id).single();
    if (!integration) return res.status(404).json({ error: 'Integration not found' });

    let success = false;
    let message = '';
    let errorMsg = null;

    try {
      switch (integration.provider) {
        case 'whatsapp':
          // Verify WhatsApp credentials by calling Meta Graph API
          if (!process.env.WHATSAPP_ACCESS_TOKEN || !process.env.WHATSAPP_PHONE_NUMBER_ID) {
            throw new Error('WhatsApp credentials not configured');
          }
          const waResp = await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}`, {
            headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` },
          });
          if (!waResp.ok) throw new Error('WhatsApp API verification failed');
          success = true;
          message = 'WhatsApp Business API connection verified';
          break;

        case 'freeai':
          if (!process.env.FREE_AI_API_KEY) throw new Error('Free.ai API key not configured');
          const aiResp = await fetch(`${process.env.FREE_AI_API_URL || 'https://api.free.ai'}/v1/status`, {
            headers: { Authorization: `Bearer ${process.env.FREE_AI_API_KEY}` },
          });
          if (!aiResp.ok) throw new Error('Free.ai API verification failed');
          success = true;
          message = 'Free.ai API connection verified';
          break;

        default:
          throw new Error(`Connection test not implemented for provider: ${integration.provider}`);
      }
    } catch (e) {
      success = false;
      errorMsg = e.message;
      message = `Connection failed: ${e.message}`;
    }

    const { data: updated, error: uErr } = await supabase
      .from('integrations')
      .update({
        status: success ? 'connected' : 'error',
        last_tested_at: new Date().toISOString(),
        last_test_result: success ? 'success' : 'failed',
        error_message: errorMsg,
        updated_at: new Date().toISOString(),
      })
      .eq('id', req.params.id)
      .select()
      .single();

    if (uErr) throw uErr;

    await auditLog({
      employeeId: req.user.id,
      companyId: null,
      action: 'integrations:test',
      resource: 'integrations',
      resourceId: req.params.id,
      details: { provider: integration.provider, success, message },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ ...safeIntegration(updated), success, message });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Integration test failed' });
  }
});

function safeIntegration(i) {
  return {
    id: i.id,
    name: i.name,
    provider: i.provider,
    status: i.status,
    configured: Boolean(i.configuration && Object.keys(i.configuration || {}).length > 0),
    lastTested: i.last_tested_at,
    lastTestResult: i.last_test_result,
    errorMessage: i.error_message || null,
    createdAt: i.created_at,
    updatedAt: i.updated_at,
  };
}

async function isPlatformOwner(userId) {
  if (!userId) return false;
  const { data } = await supabase.from('employees').select('is_platform_owner').eq('user_id', userId).single();
  return Boolean(data && data.is_platform_owner === true);
}

export default router;
