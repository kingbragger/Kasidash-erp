import express from 'express';
import { authenticate } from '../middleware/auth.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// Free.ai API call (server-side proxy - credentials never exposed to client)
// ---------------------------------------------------------------------------

router.post('/completion', authenticate, async (req, res) => {
  try {
    const { prompt, systemPrompt, temperature = 0.7, maxTokens = 1000 } = req.body || {};
    if (!prompt) return res.status(400).json({ error: 'prompt is required' });

    const apiKey = process.env.FREE_AI_API_KEY;
    const apiUrl = process.env.FREE_AI_API_URL || 'https://api.free.ai';

    if (!apiKey) {
      return res.status(501).json({
        error: 'Free.ai API not configured',
        hint: 'Set FREE_AI_API_KEY in your environment to enable AI features.',
        fallback: null,
      });
    }

    try {
      const response = await fetch(`${apiUrl}/v1/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          prompt,
          system_prompt: systemPrompt || 'You are a helpful business assistant.',
          temperature,
          max_tokens: maxTokens,
        }),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`Free.ai API error: ${response.status} ${errText}`);
      }

      const data = await response.json();
      return res.json({ success: true, completion: data.completion || data.text || data, usage: data.usage });
    } catch (fetchErr) {
      return res.status(502).json({ error: 'AI provider unavailable', detail: fetchErr.message });
    }
  } catch (err) {
    return res.status(500).json({ error: err.message || 'AI completion failed' });
  }
});

// ---------------------------------------------------------------------------
// AI: generate customer reply (uses conversation context)
// ---------------------------------------------------------------------------

router.post('/generate-reply', authenticate, async (req, res) => {
  try {
    const { conversationId, customerName, messageContext, tone = 'professional' } = req.body || {};
    if (!conversationId || !messageContext) {
      return res.status(400).json({ error: 'conversationId and messageContext are required' });
    }

    const systemPrompt = `You are a professional customer service representative for KasiDash & BuildForge (Pty) Ltd.
Draft a concise, ${tone} reply to a customer message. Do not invent facts. If information is missing, ask for it.
Customer: ${customerName || 'Valued Customer'}`;

    const prompt = `Customer message context:\n${messageContext}\n\nDraft a reply:`;

    const { data } = await fetch(`${process.env.FREE_AI_API_URL || 'https://api.free.ai'}/v1/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.FREE_AI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prompt, system_prompt: systemPrompt, temperature: 0.5, max_tokens: 500 }),
    }).then((r) => r.json());

    return res.json({ success: true, draftReply: data.completion || data.text || data, requiresApproval: true });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to generate reply' });
  }
});

// ---------------------------------------------------------------------------
// AI: summarize a WhatsApp conversation
// ---------------------------------------------------------------------------

router.post('/summarize-conversation', authenticate, async (req, res) => {
  try {
    const { conversationId } = req.body || {};
    if (!conversationId) return res.status(400).json({ error: 'conversationId is required' });

    const { data: messages } = await fetch(`${process.env.FREE_AI_API_URL || 'https://api.free.ai'}/v1/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.FREE_AI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: `Summarize the following WhatsApp conversation into key points, action items, and customer sentiment:\n\n[conversation: ${conversationId}]`,
        system_prompt: 'You are an expert business analyst. Summarize conversations concisely.',
        temperature: 0.3,
        max_tokens: 400,
      }),
    }).then((r) => r.json());

    return res.json({ success: true, summary: data.completion || data.text || data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to summarize conversation' });
  }
});

// ---------------------------------------------------------------------------
// AI status / configuration check
// ---------------------------------------------------------------------------

router.get('/status', authenticate, async (_req, res) => {
  try {
    const configured = Boolean(process.env.FREE_AI_API_KEY);
    return res.json({
      aiProvider: 'Free.ai',
      configured,
      message: configured ? 'AI assistant is ready' : 'Set FREE_AI_API_KEY to enable AI features',
      features: {
        generateReply: configured,
        summarizeConversation: configured,
        recommendProducts: configured,
        generateReports: configured,
        chatbot: configured,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
