/**
 * src/services/instagram.js – Instagram Graph API / Messaging API client
 *
 * Handles:
 *  • Webhook verification (GET)
 *  • Incoming message parsing (POST)
 *  • Sending replies back via the Send API
 *  • Signature verification for security
 */
const crypto = require('crypto');
const axios = require('axios');
const config = require('../../config');
const logger = require('../utils/logger');

const GRAPH_API_BASE = 'https://graph.facebook.com/v19.0';

// ── Webhook verification (responds to Meta's GET challenge) ──
function verifyWebhook(req, res) {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === config.meta.verifyToken) {
    logger.info('Webhook verified successfully');
    return res.status(200).send(challenge);
  }
  logger.warn('Webhook verification failed — token mismatch');
  return res.sendStatus(403);
}

// ── Validate request signature from Meta ─────────────────────
function validateSignature(req) {
  // Skip validation if app secret is not configured or is a placeholder
  const secret = config.meta.appSecret;
  if (!secret || secret === 'your-meta-app-secret' || secret.startsWith('your-')) {
    logger.debug('Signature validation skipped — META_APP_SECRET not configured');
    return true;
  }

  const signature = req.headers['x-hub-signature-256'];
  if (!signature) {
    logger.warn('No x-hub-signature-256 header found in webhook request');
    return false;
  }

  try {
    const expected = 'sha256=' +
      crypto.createHmac('sha256', secret)
        .update(req.rawBody || JSON.stringify(req.body))
        .digest('hex');
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  } catch (err) {
    logger.error('Signature validation error: ' + err.message);
    return false;
  }
}

// ── Parse incoming webhook payload into normalised messages ──
function parseIncomingMessages(body) {
  const messages = [];

  logger.debug(`Webhook payload object: "${body.object}"`);

  if (body.object !== 'instagram') {
    logger.debug(`Ignoring non-instagram webhook object: "${body.object}"`);
    return messages;
  }

  const myIgId = config.meta.instagramAccountId;

  for (const entry of body.entry || []) {
    logger.debug(`Processing entry ID: ${entry.id}, messaging events: ${(entry.messaging || []).length}`);

    for (const messaging of entry.messaging || []) {
      // Skip read receipts, delivery confirmations, reactions
      if (messaging.read || messaging.delivery || messaging.reaction) {
        logger.debug('Skipping non-message event (read/delivery/reaction)');
        continue;
      }

      // Skip echo messages (messages sent BY the bot)
      if (messaging.message && messaging.message.is_echo) {
        logger.debug('Skipping echo message (sent by bot)');
        continue;
      }

      // Skip messages from our own account (self-reply prevention)
      if (myIgId && messaging.sender && messaging.sender.id === myIgId) {
        logger.debug(`Skipping self-message from our account ${myIgId}`);
        continue;
      }

      // Only process text messages
      if (messaging.message && messaging.message.text) {
        logger.info(`📩 Incoming DM from ${messaging.sender.id}: "${messaging.message.text.substring(0, 100)}"`);
        messages.push({
          senderId: messaging.sender.id,
          recipientId: messaging.recipient.id,
          timestamp: messaging.timestamp,
          messageId: messaging.message.mid,
          text: messaging.message.text,
        });
      } else {
        logger.debug(`Skipping non-text message event: ${JSON.stringify(messaging).substring(0, 200)}`);
      }
    }
  }

  return messages;
}

// ── Send a text reply back to a user ─────────────────────────
async function sendTextMessage(recipientId, text) {
  const url = `${GRAPH_API_BASE}/me/messages`;

  // Instagram has a 1000-char limit per message; split if needed
  const chunks = splitMessage(text, 1000);

  for (const chunk of chunks) {
    try {
      await axios.post(url, {
        recipient: { id: recipientId },
        message: { text: chunk },
      }, {
        params: { access_token: config.meta.pageAccessToken },
        timeout: 10000,
      });
      logger.debug(`Sent message to ${recipientId}: ${chunk.substring(0, 80)}…`);
    } catch (err) {
      logger.error(`Failed to send message to ${recipientId}: ${err.response?.data?.error?.message || err.message}`);
      throw err;
    }
  }
}

// ── Send typing indicator ────────────────────────────────────
async function sendTypingIndicator(recipientId, action = 'typing_on') {
  try {
    await axios.post(`${GRAPH_API_BASE}/me/messages`, {
      recipient: { id: recipientId },
      sender_action: action,
    }, {
      params: { access_token: config.meta.pageAccessToken },
      timeout: 5000,
    });
  } catch (err) {
    // non-critical; log and move on
    logger.debug(`Typing indicator failed: ${err.message}`);
  }
}

// ── Get user profile info ────────────────────────────────────
async function getUserProfile(userId) {
  try {
    const { data } = await axios.get(`${GRAPH_API_BASE}/${userId}`, {
      params: {
        fields: 'name,username,profile_pic',
        access_token: config.meta.pageAccessToken,
      },
      timeout: 5000,
    });
    return data;
  } catch (err) {
    logger.debug(`Could not fetch profile for ${userId}: ${err.message}`);
    return { name: '', username: '' };
  }
}

// ── Utility: split long text into chunks ─────────────────────
function splitMessage(text, maxLen = 1000) {
  if (text.length <= maxLen) return [text];
  const chunks = [];
  let remaining = text;
  while (remaining.length > 0) {
    if (remaining.length <= maxLen) {
      chunks.push(remaining);
      break;
    }
    // Try to split at last sentence boundary within limit
    let splitIdx = remaining.lastIndexOf('. ', maxLen);
    if (splitIdx === -1 || splitIdx < maxLen * 0.5) {
      splitIdx = remaining.lastIndexOf(' ', maxLen);
    }
    if (splitIdx === -1) splitIdx = maxLen;
    chunks.push(remaining.substring(0, splitIdx + 1).trim());
    remaining = remaining.substring(splitIdx + 1).trim();
  }
  return chunks;
}

module.exports = {
  verifyWebhook,
  validateSignature,
  parseIncomingMessages,
  sendTextMessage,
  sendTypingIndicator,
  getUserProfile,
};
