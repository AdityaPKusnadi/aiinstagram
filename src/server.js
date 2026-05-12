/**
 * src/server.js – Main application entry point
 *
 * Starts Express server with:
 *  • Instagram webhook endpoints
 *  • Admin API routes
 *  • Static dashboard serving
 *  • Raw body capture for signature verification
 *  • Periodic Google Sheets sync
 */
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');
const config = require('../config');
const logger = require('./utils/logger');
const googleSheets = require('./services/googleSheets');

// ── Express app setup ────────────────────────────────────────
const app = express();

// Security headers (relaxed for admin dashboard)
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));
app.use(cors());
app.use(morgan('short', { stream: { write: (msg) => logger.info(msg.trim()) } }));

// Raw body capture (needed for webhook signature verification)
app.use(express.json({
  verify: (req, _res, buf) => { req.rawBody = buf; },
  limit: '1mb',
}));
app.use(express.urlencoded({ extended: true }));

// ── Static files — Admin Dashboard ──────────────────────────
app.use('/dashboard', express.static(path.join(__dirname, 'public')));

// ── Routes ───────────────────────────────────────────────────
app.use('/webhook', require('./routes/webhook'));
app.use('/api/admin', require('./routes/admin'));

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    concurrent: require('./services/chatbot').getActiveConcurrentCount(),
  });
});

// Debug: test AI reply without Instagram (open in browser)
app.get('/test-ai', async (req, res) => {
  const message = req.query.msg || 'Hi, tell me about your products';
  const deepseek = require('./services/deepseek');
  const db = require('./database/db');
  try {
    const prompt = db.prepare('SELECT content FROM system_prompts WHERE is_active = 1 LIMIT 1').get();
    const result = await deepseek.generateReply(
      [{ role: 'user', content: message }],
      prompt?.content || 'You are a helpful assistant.'
    );
    res.json({
      userMessage: message,
      botReply: result.reply,
      confidence: result.confidence,
      language: result.language,
      latency: result.latency + 'ms',
      handoffNeeded: result.handoffNeeded,
      leadData: result.leadData,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Debug: show recent conversations & messages (check if webhook saves data)
app.get('/debug-conversations', (req, res) => {
  const db = require('./database/db');
  const conversations = db.prepare(`
    SELECT c.*, 
      (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id) as msg_count,
      (SELECT content FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_msg
    FROM conversations c ORDER BY c.updated_at DESC LIMIT 20
  `).all();
  res.json({ conversations });
});

// Root redirect to dashboard
app.get('/', (req, res) => {
  res.redirect('/dashboard');
});

// ── Error handler ────────────────────────────────────────────
app.use((err, req, res, _next) => {
  logger.error(`Unhandled error: ${err.message}`);
  res.status(500).json({ error: 'Internal server error' });
});

// ── Start server ─────────────────────────────────────────────
const PORT = config.port;
app.listen(PORT, () => {
  logger.info(`🚀 AI Instagram Chatbot server running on port ${PORT}`);
  logger.info(`📊 Dashboard: http://localhost:${PORT}/dashboard`);
  logger.info(`🔗 Webhook URL: http://localhost:${PORT}/webhook`);
  logger.info(`💚 Health check: http://localhost:${PORT}/health`);

  // Initialise Google Sheets (non-blocking)
  googleSheets.init();
  googleSheets.ensureHeaders().catch(() => {});

  // Periodic Sheets sync every 5 minutes
  setInterval(async () => {
    try {
      const result = await googleSheets.syncUnexportedLeads();
      if (result.synced > 0) {
        logger.info(`Periodic sync: ${result.synced} leads exported to Sheets`);
      }
    } catch (err) {
      logger.debug('Periodic sheets sync skipped: ' + err.message);
    }
  }, 5 * 60 * 1000);
});

module.exports = app;
