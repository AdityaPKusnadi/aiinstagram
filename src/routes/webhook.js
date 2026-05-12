/**
 * src/routes/webhook.js – Instagram webhook endpoint
 *
 * GET  /webhook  → Meta verification challenge
 * POST /webhook  → Incoming DM events
 */
const express = require('express');
const router = express.Router();
const instagram = require('../services/instagram');
const chatbot = require('../services/chatbot');
const logger = require('../utils/logger');

// ── GET: Webhook verification ────────────────────────────────
router.get('/', (req, res) => {
  instagram.verifyWebhook(req, res);
});

// ── POST: Incoming messages ──────────────────────────────────
router.post('/', async (req, res) => {
  // Always respond 200 immediately (Meta requires < 20s response)
  res.sendStatus(200);

  try {
    logger.info(`📨 Webhook POST received — object: "${req.body?.object}", entries: ${req.body?.entry?.length || 0}`);
    logger.debug(`Full webhook payload: ${JSON.stringify(req.body).substring(0, 500)}`);

    // Validate signature
    if (!instagram.validateSignature(req)) {
      logger.warn('❌ Invalid webhook signature — ignoring payload');
      return;
    }
    logger.debug('✅ Signature validation passed');

    // Parse incoming messages
    const messages = instagram.parseIncomingMessages(req.body);

    if (messages.length === 0) {
      logger.debug('Webhook received with no processable text messages');
      return;
    }

    logger.info(`✅ Processing ${messages.length} message(s) from webhook`);

    // Process each message concurrently
    const results = await Promise.allSettled(
      messages.map(msg => chatbot.handleIncomingMessage(msg))
    );

    // Log results
    for (const [i, result] of results.entries()) {
      if (result.status === 'rejected') {
        logger.error(`Message ${i} processing failed: ${result.reason}`);
      } else {
        logger.debug(`Message ${i} processed successfully`);
      }
    }

  } catch (err) {
    logger.error('Webhook processing error: ' + err.message + '\n' + err.stack);
  }
});

module.exports = router;
