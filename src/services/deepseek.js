/**
 * src/services/deepseek.js – DeepSeek AI chat completion client
 *
 * Provides:
 *  • Context-aware message generation with conversation history
 *  • Language detection & multilingual support
 *  • Confidence scoring for handoff decisions
 *  • Lead data extraction from model output
 */
const axios = require('axios');
const config = require('../../config');
const logger = require('../utils/logger');

const client = axios.create({
  baseURL: config.deepseek.baseUrl,
  headers: {
    'Authorization': `Bearer ${config.deepseek.apiKey}`,
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

/**
 * Generate a chat completion from DeepSeek.
 *
 * @param {Array<{role: string, content: string}>} messages  – Full conversation history
 * @param {string} systemPrompt                              – System-level instructions
 * @param {object} opts                                      – Extra options
 * @returns {{ reply: string, confidence: number, language: string, leadData: object|null, handoffNeeded: boolean }}
 */
async function generateReply(messages, systemPrompt, opts = {}) {
  const startTime = Date.now();

  const fullMessages = [
    { role: 'system', content: systemPrompt },
    ...messages,
  ];

  try {
    const { data } = await client.post('/chat/completions', {
      model: config.deepseek.model,
      messages: fullMessages,
      max_tokens: opts.maxTokens || config.deepseek.maxReplyTokens,
      temperature: opts.temperature ?? 0.7,
      top_p: 0.9,
      stream: false,
    });

    const rawReply = data.choices?.[0]?.message?.content?.trim() || '';
    const latency = Date.now() - startTime;
    logger.info(`DeepSeek reply generated in ${latency}ms (${rawReply.length} chars)`);

    // Parse reply for special markers
    const result = parseAIResponse(rawReply);
    result.latency = latency;
    result.tokensUsed = data.usage?.total_tokens || 0;

    return result;
  } catch (err) {
    logger.error(`DeepSeek API error: ${err.response?.data?.error?.message || err.message}`);
    throw new Error('AI service temporarily unavailable');
  }
}

/**
 * Parse the raw AI response for:
 *  – HANDOFF_NEEDED: marker  → flag for human handoff
 *  – LEAD_DATA: {...}        → extracted lead JSON
 *  – Confidence heuristic    → simple keyword-based scoring
 *  – Language detection       → from reply patterns
 */
function parseAIResponse(raw) {
  let reply = raw;
  let handoffNeeded = false;
  let leadData = null;
  let confidence = 0.85; // default high confidence

  // Check for handoff marker
  if (raw.startsWith('HANDOFF_NEEDED:')) {
    handoffNeeded = true;
    reply = raw.replace(/^HANDOFF_NEEDED:\s*/, '');
    confidence = 0.2;
  }

  // Extract lead data
  const leadMatch = raw.match(/LEAD_DATA:\s*(\{[^}]+\})/);
  if (leadMatch) {
    try {
      leadData = JSON.parse(leadMatch[1]);
      // Remove the LEAD_DATA line from the visible reply
      reply = reply.replace(/LEAD_DATA:\s*\{[^}]+\}/, '').trim();
    } catch (e) {
      logger.warn('Failed to parse LEAD_DATA JSON from AI response');
    }
  }

  // Simple confidence heuristics
  const uncertainPhrases = [
    "i'm not sure", "i don't know", "i'm unsure", "i cannot",
    "i am not sure", "je ne suis pas sûr", "no estoy seguro",
    "i'm not certain", "that's outside my",
  ];
  const lowerReply = reply.toLowerCase();
  for (const phrase of uncertainPhrases) {
    if (lowerReply.includes(phrase)) {
      confidence = Math.min(confidence, 0.35);
      break;
    }
  }

  // Detect language (simple heuristic based on character sets)
  const language = detectLanguage(reply);

  return { reply, confidence, language, leadData, handoffNeeded };
}

/**
 * Basic language detection heuristic.
 * In production you'd use a proper library; this covers the main cases.
 */
function detectLanguage(text) {
  // Arabic
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  // Chinese
  if (/[\u4E00-\u9FFF]/.test(text)) return 'zh';
  // Japanese
  if (/[\u3040-\u30FF]/.test(text)) return 'ja';
  // Korean
  if (/[\uAC00-\uD7AF]/.test(text)) return 'ko';
  // Cyrillic (Russian, etc.)
  if (/[\u0400-\u04FF]/.test(text)) return 'ru';
  // Thai
  if (/[\u0E00-\u0E7F]/.test(text)) return 'th';
  // Spanish indicators (checked before French to avoid false matches on shared words like "est")
  if (/\b(hola|gracias|está|estás|cómo|por favor|nosotros|buenos|días|buenas)\b/i.test(text)) return 'es';
  // French indicators
  if (/\b(je|nous|vous|merci|bonjour|est|sont|les)\b/i.test(text)) return 'fr';
  // German indicators
  if (/\b(ich|wir|danke|bitte|ist|sind|haben)\b/i.test(text)) return 'de';
  // Portuguese indicators
  if (/\b(obrigado|obrigada|você|está|são|bom dia)\b/i.test(text)) return 'pt';

  return 'en';
}

/**
 * Build the system prompt with dynamic settings.
 */
function buildSystemPrompt(basePrompt, settings = {}) {
  let prompt = basePrompt;

  if (settings.brandName) {
    prompt = prompt.replace(/our brand/gi, settings.brandName);
  }

  if (settings.multilingualEnabled === false) {
    prompt += '\n\nIMPORTANT: Always respond in English only, regardless of the visitor\'s language.';
  }

  if (settings.additionalContext) {
    prompt += `\n\nAdditional context:\n${settings.additionalContext}`;
  }

  return prompt;
}

module.exports = {
  generateReply,
  parseAIResponse,
  detectLanguage,
  buildSystemPrompt,
};
