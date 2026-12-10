import express from 'express';
import crypto from 'crypto';
import { supabase, supabaseAdmin } from '../../supabase.js';
import { authenticate } from '../../middleware/auth.js';
import { auditLog } from '../../middleware/audit.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// WhatsApp webhook verification (GET)
// Meta sends a GET request with hub.mode, hub.verify_token, hub.challenge
// ---------------------------------------------------------------------------

router.get('/verify', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN;

  if (mode && token) {
    if (mode === 'subscribe' && token === expectedToken) {
      console.log('[WhatsApp] Webhook verified successfully');
      return res.status(200).send(challenge);
    } else {
      return res.status(403).send('Forbidden - verification token mismatch');
    }
  }

  return res.status(400).send('Bad Request - missing webhook parameters');
});

// ---------------------------------------------------------------------------
// WhatsApp webhook incoming messages (POST)
// ---------------------------------------------------------------------------

router.post('/', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const signature = req.get('X-Hub-Signature-256');
    const body = req.body;

    // Signature validation
    const appSecret = process.env.WHATSAPP_APP_SECRET;
    if (appSecret && signature) {
      const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(body).digest('hex');
      const valid = crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
      if (!valid) {
        console.error('[WhatsApp] Invalid signature');
        return res.status(401).send('Unauthorized');
      }
    }

    // Parse payload (supports both raw buffer and already-parsed)
    let payload;
    try {
      payload = typeof body === 'string' ? JSON.parse(body) : JSON.parse(Buffer.from(body).toString('utf8'));
    } catch (e) {
      return res.status(400).send('Invalid JSON');
    }

    // Ack immediately
    res.status(200).send('EVENT_RECEIVED');

    // Process asynchronously
    processWhatsAppPayload(payload).catch((err) => {
      console.error('[WhatsApp] Processing error:', err.message);
    });
  } catch (err) {
    console.error('[WhatsApp] Webhook error:', err.message);
    if (!res.headersSent) res.status(500).send('Internal Server Error');
  }
});

async function processWhatsAppPayload(payload) {
  const entries = payload.entry || [];
  for (const entry of entries) {
    const changes = entry.changes || [];
    for (const change of changes) {
      const value = change.value || {};
      const messages = value.messages || [];
      const contacts = value.contacts || [];
      const metadata = value.metadata || {};

      const phoneNumberId = metadata.phone_number_id;

      // Process statuses (delivery/read receipts)
      const statuses = value.statuses || [];
      for (const status of statuses) {
        await updateMessageStatus(status);
      }

      // Process inbound messages
      for (const message of messages) {
        await handleInboundMessage(message, contacts, phoneNumberId, value);
      }
    }
  }
}

async function handleInboundMessage(message, contacts, phoneNumberId, value) {
  const { id: messageId, from, timestamp, type } = message;

  // Deduplication: check if we already processed this message
  const { data: existing } = await supabase
    .from('whatsapp_messages')
    .select('id')
    .eq('external_message_id', messageId)
    .single();

  if (existing) return; // already processed

  // Find or create customer profile from phone number
  let customer = null;
  const { data: cust } = await supabase
    .from('customers')
    .select('*')
    .ilike('phone', from)
    .limit(1)
    .single();

  if (cust) {
    customer = cust;
  } else {
    // Auto-create customer profile
    const contact = (contacts || []).find((c) => c.wa_id === from.replace(/\+/g, '')) || {};
    const { data: newCust, error } = await supabase
      .from('customers')
      .insert({
        first_name: contact.profile ? contact.profile.name : null,
        phone: from,
        status: 'active',
        lead_source: 'whatsapp',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();
    if (!error && newCust) customer = newCust;

    // Auto-create a lead
    if (newCust) {
      await supabase.from('leads').insert({
        company_id: newCust.company_id,
        first_name: newCust.first_name || 'WhatsApp',
        last_name: newCust.last_name || 'Customer',
        phone: from,
        status: 'new',
        source: 'whatsapp',
        customer_id: newCust.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
    }
  }

  // Find or create conversation
  let conversation = null;
  if (customer) {
    const { data: conv } = await supabase
      .from('whatsapp_conversations')
      .select('*')
      .eq('customer_id', customer.id)
      .eq('phone_number_id', phoneNumberId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .single();

    if (conv) {
      conversation = conv;
    } else {
      const { data: newConv } = await supabase
        .from('whatsapp_conversations')
        .insert({
          company_id: customer.company_id,
          customer_id: customer.id,
          phone_number_id,
          status: 'open',
          priority: 'normal',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();
      conversation = newConv;
    }
  }

  // Store the message
  const messagePayload = {
    external_message_id: messageId,
    conversation_id: conversation ? conversation.id : null,
    customer_id: customer ? customer.id : null,
    direction: 'inbound',
    type,
    content: extractMessageContent(message),
    status: 'delivered',
    sent_at: new Date(timestamp * 1000).toISOString(),
    external_data: message,
    created_at: new Date().toISOString(),
  };

  await supabase.from('whatsapp_messages').insert(messagePayload);

  // Update conversation last activity
  if (conversation) {
    await supabase
      .from('whatsapp_conversations')
      .update({ updated_at: new Date().toISOString(), unread_count: (conversation.unread_count || 0) + 1 })
      .eq('id', conversation.id);

    // Realtime broadcast
    await supabase.channel(`conv:${conversation.id}`).send({
      type: 'broadcast',
      event: 'new_message',
      payload: messagePayload,
    }).catch(() => {});
  }

  // Audit
  await auditLog({
    employeeId: null,
    companyId: customer ? customer.company_id : null,
    action: 'whatsapp:message_inbound',
    resource: 'whatsapp_messages',
    resourceId: messageId,
    details: { from, type },
    ipAddress: null,
    userAgent: 'whatsapp-webhook',
  });
}

async function updateMessageStatus(status) {
  const { id: externalId, status: msgStatus, conversation_id, timestamp } = status || {};
  if (!externalId) return;
  await supabase
    .from('whatsapp_messages')
    .update({ status: msgStatus, updated_at: new Date().toISOString() })
    .eq('external_message_id', externalId);
}

function extractMessageContent(message) {
  if (message.text) return message.text.body;
  if (message.image) return `[Image] ${message.image.caption || ''}`;
  if (message.video) return `[Video] ${message.video.caption || ''}`;
  if (message.document) return `[Document] ${message.document.filename || ''}`;
  if (message.audio) return `[Voice Note]`;
  if (message.sticker) return `[Sticker]`;
  if (message.location) return `[Location]`;
  if (message.contacts) return `[Contact]`;
  return `[${message.type || 'unknown'} message]`;
}

// ---------------------------------------------------------------------------
// Send a WhatsApp message (outbound) - server-side, requires approval flow
// ---------------------------------------------------------------------------

router.post('/send', authenticate, async (req, res) => {
  try {
    const { to, type = 'text', content, templateName, templateParams, conversationId } = req.body || {};
    if (!to || !content && !templateName) {
      return res.status(400).json({ error: 'Recipient and content/template are required' });
    }

    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    if (!accessToken || !phoneNumberId) {
      return res.status(501).json({ error: 'WhatsApp Business API not configured. Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID.' });
    }

    const url = `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`;

    let payload;
    if (templateName) {
      payload = {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: { name: templateName, language: { code: 'en' }, components: templateParams || [] },
      };
    } else {
      payload = { messaging_product: 'whatsapp', to, type, text: { body: content } };
    }

    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const result = await resp.json();

    if (!resp.ok) {
      console.error('[WhatsApp] Send error:', result);
      return res.status(resp.status).json({ error: 'Failed to send WhatsApp message', detail: result });
    }

    // Store outbound message
    const { data: message, error } = await supabase
      .from('whatsapp_messages')
      .insert({
        conversation_id: conversationId || null,
        direction: 'outbound',
        type,
        content,
        status: 'sent',
        external_message_id: result.messages?.[0]?.id || null,
        sent_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        external_data: result,
      })
      .select()
      .single();

    if (error) throw error;

    await auditLog({
      employeeId: req.user.id,
      companyId: null,
      action: 'whatsapp:message_outbound',
      resource: 'whatsapp_messages',
      resourceId: message ? message.id : null,
      details: { to, type, templateName },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    });

    return res.json({ success: true, message, result });
  } catch (err) {
    console.error('[WhatsApp] Send error:', err.message);
    return res.status(500).json({ error: err.message || 'Failed to send message' });
  }
});

// ---------------------------------------------------------------------------
// List conversations (scoped to company via middleware not applied here; keep open)
// ---------------------------------------------------------------------------

router.get('/conversations', authenticate, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('whatsapp_conversations')
      .select(`
        *,
        customer:customers(*),
        assignedEmployee:employees(id, employee_number, first_name, last_name)
      `)
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return res.json({ conversations: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
