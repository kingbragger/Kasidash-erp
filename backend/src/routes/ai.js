import express from 'express';
import { authenticate } from '../middleware/auth.js';

const router = express.Router();

// ---------------------------------------------------------------------------
// Free.ai API call (server-side proxy - credentials never exposed to client)
// Uses OpenAI-compatible /v1/chat/completions endpoint with model qwen7b
// ---------------------------------------------------------------------------

const FREE_AI_MODEL = 'qwen7b';

async function freeAiChat(systemPrompt, userPrompt, temperature, maxTokens) {
  const apiKey = process.env.FREE_AI_API_KEY;
  const apiUrl = process.env.FREE_AI_API_URL || 'https://api.free.ai';

  if (!apiKey) {
    throw new Error('Free.ai API key not configured');
  }

  const response = await fetch(`${apiUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: FREE_AI_MODEL,
      messages: [
        { role: 'system', content: systemPrompt || 'You are a helpful business assistant.' },
        { role: 'user', content: userPrompt },
      ],
      temperature,
      max_tokens: maxTokens,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Free.ai API error: ${response.status} ${errText}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || null;
}

// ---------------------------------------------------------------------------
// AI: completion
// ---------------------------------------------------------------------------

router.post('/completion', authenticate, async (req, res) => {
  try {
    const { prompt, systemPrompt, temperature = 0.7, maxTokens = 1000 } = req.body || {};
    if (!prompt) return res.status(400).json({ error: 'prompt is required' });

    try {
      const completion = await freeAiChat(systemPrompt, prompt, temperature, maxTokens);
      return res.json({ success: true, completion, usage: null });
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

    try {
      const draftReply = await freeAiChat(systemPrompt, prompt, 0.5, 500);
      return res.json({ success: true, draftReply, requiresApproval: true });
    } catch (fetchErr) {
      return res.status(502).json({ error: 'AI provider unavailable', detail: fetchErr.message });
    }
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

    try {
      const summary = await freeAiChat(
        'You are an expert business analyst. Summarize conversations concisely.',
        `Summarize the following WhatsApp conversation into key points, action items, and customer sentiment:\n\n[conversation: ${conversationId}]`,
        0.3,
        400
      );
      return res.json({ success: true, summary });
    } catch (fetchErr) {
      return res.status(502).json({ error: 'AI provider unavailable', detail: fetchErr.message });
    }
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
