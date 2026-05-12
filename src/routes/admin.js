/**
 * src/routes/admin.js – Admin dashboard API routes
 *
 * All routes are protected by basic auth middleware.
 * Provides endpoints for:
 *  • Dashboard stats
 *  • Conversation management
 *  • Lead management & export
 *  • System prompt management
 *  • Settings management
 *  • Human agent actions
 */
const express = require('express');
const router = express.Router();
const config = require('../../config');
const db = require('../database/db');
const conversationService = require('../services/conversation');
const leadsService = require('../services/leads');
const googleSheets = require('../services/googleSheets');
const chatbot = require('../services/chatbot');
const logger = require('../utils/logger');

// ── Basic auth middleware ────────────────────────────────────
router.use((req, res, next) => {
  // Skip auth for static dashboard files
  if (req.path === '/' || req.path.endsWith('.html') || req.path.endsWith('.css') || req.path.endsWith('.js') || req.path.endsWith('.ico')) {
    return next();
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Basic ')) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Admin"');
    return res.status(401).json({ error: 'Authentication required' });
  }

  const [user, pass] = Buffer.from(authHeader.split(' ')[1], 'base64').toString().split(':');
  if (user === config.admin.username && pass === config.admin.password) {
    return next();
  }

  res.setHeader('WWW-Authenticate', 'Basic realm="Admin"');
  return res.status(401).json({ error: 'Invalid credentials' });
});

// ══════════════════════════════════════════════════════════════
// DASHBOARD STATS
// ══════════════════════════════════════════════════════════════
router.get('/stats', (req, res) => {
  try {
    const stats = conversationService.getStats();
    stats.concurrent = chatbot.getActiveConcurrentCount();
    stats.sheetsConnected = googleSheets.isReady();
    res.json(stats);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════
// CONVERSATIONS
// ══════════════════════════════════════════════════════════════
router.get('/conversations', (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const perPage = parseInt(req.query.per_page) || 20;
    const result = conversationService.listConversations(page, perPage);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/conversations/search', (req, res) => {
  try {
    const conversations = conversationService.searchConversations(req.query.q || '');
    res.json({ conversations });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/conversations/:id', (req, res) => {
  try {
    const detail = conversationService.getConversationDetail(req.params.id);
    if (!detail) return res.status(404).json({ error: 'Conversation not found' });
    res.json(detail);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Human agent reply
router.post('/conversations/:id/reply', async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: 'Text is required' });
    await chatbot.sendHumanReply(req.params.id, text);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Hand off conversation to human
router.post('/conversations/:id/handoff', (req, res) => {
  try {
    conversationService.updateStatus(req.params.id, 'handed_off');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Resume AI handling
router.post('/conversations/:id/resume', (req, res) => {
  try {
    chatbot.resumeAI(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Close conversation
router.post('/conversations/:id/close', (req, res) => {
  try {
    conversationService.updateStatus(req.params.id, 'closed');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════
// LEADS
// ══════════════════════════════════════════════════════════════
router.get('/leads', (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const perPage = parseInt(req.query.per_page) || 20;
    const result = leadsService.getLeads(page, perPage);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/leads/search', (req, res) => {
  try {
    const leads = leadsService.searchLeads(req.query.q || '');
    res.json({ leads });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/leads/export/csv', (req, res) => {
  try {
    const csv = leadsService.exportCSV();
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=leads-export.csv');
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/leads/sync-sheets', async (req, res) => {
  try {
    const result = await googleSheets.syncUnexportedLeads();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/leads/:id', (req, res) => {
  try {
    leadsService.deleteLead(parseInt(req.params.id));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════
// SYSTEM PROMPTS
// ══════════════════════════════════════════════════════════════
router.get('/prompts', (req, res) => {
  try {
    const prompts = db.prepare('SELECT * FROM system_prompts ORDER BY is_active DESC, updated_at DESC').all();
    res.json({ prompts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/prompts', (req, res) => {
  try {
    const { name, content } = req.body;
    if (!name || !content) return res.status(400).json({ error: 'Name and content required' });
    db.prepare('INSERT INTO system_prompts (name, content) VALUES (?, ?)').run(name, content);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/prompts/:id', (req, res) => {
  try {
    const { name, content } = req.body;
    db.prepare('UPDATE system_prompts SET name = ?, content = ?, updated_at = datetime("now") WHERE id = ?')
      .run(name, content, req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/prompts/:id/activate', (req, res) => {
  try {
    db.prepare('UPDATE system_prompts SET is_active = 0').run();
    db.prepare('UPDATE system_prompts SET is_active = 1 WHERE id = ?').run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/prompts/:id', (req, res) => {
  try {
    const prompt = db.prepare('SELECT * FROM system_prompts WHERE id = ?').get(req.params.id);
    if (prompt?.is_active) return res.status(400).json({ error: 'Cannot delete active prompt' });
    db.prepare('DELETE FROM system_prompts WHERE id = ?').run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════
// SETTINGS
// ══════════════════════════════════════════════════════════════
router.get('/settings', (req, res) => {
  try {
    const rows = db.prepare('SELECT key, value FROM settings').all();
    const settings = {};
    for (const r of rows) settings[r.key] = r.value;
    res.json({ settings });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/settings', (req, res) => {
  try {
    const { settings } = req.body;
    if (!settings) return res.status(400).json({ error: 'Settings object required' });
    const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    const transaction = db.transaction((entries) => {
      for (const [key, value] of entries) {
        upsert.run(key, String(value));
      }
    });
    transaction(Object.entries(settings));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
