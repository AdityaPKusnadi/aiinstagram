/**
 * src/services/conversation.js – Conversation & message persistence
 *
 * Manages the full lifecycle of a DM conversation:
 *  • Find or create conversation by Instagram user ID
 *  • Append messages (user, assistant, system, human_agent)
 *  • Retrieve history for AI context window
 *  • Update conversation status (active → handed_off → closed)
 */
const { v4: uuidv4 } = require('uuid');
const db = require('../database/db');
const logger = require('../utils/logger');

// ── Prepared statements (created once) ───────────────────────
const stmts = {
  findConv: db.prepare(`
    SELECT * FROM conversations WHERE instagram_user_id = ? AND status != 'closed'
    ORDER BY updated_at DESC LIMIT 1
  `),
  createConv: db.prepare(`
    INSERT INTO conversations (id, instagram_user_id, instagram_username, status, language)
    VALUES (?, ?, ?, 'active', ?)
  `),
  updateConv: db.prepare(`
    UPDATE conversations SET status = ?, language = ?, updated_at = datetime('now') WHERE id = ?
  `),
  updateConvUsername: db.prepare(`
    UPDATE conversations SET instagram_username = ?, updated_at = datetime('now') WHERE id = ?
  `),
  insertMsg: db.prepare(`
    INSERT INTO messages (conversation_id, role, content, confidence) VALUES (?, ?, ?, ?)
  `),
  getMessages: db.prepare(`
    SELECT role, content, created_at FROM messages
    WHERE conversation_id = ? ORDER BY created_at ASC
  `),
  getRecentMessages: db.prepare(`
    SELECT role, content, created_at FROM messages
    WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?
  `),
  getConvById: db.prepare(`SELECT * FROM conversations WHERE id = ?`),
  listConversations: db.prepare(`
    SELECT c.*, 
           (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id) as message_count,
           (SELECT content FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message
    FROM conversations c ORDER BY c.updated_at DESC LIMIT ? OFFSET ?
  `),
  countConversations: db.prepare(`SELECT COUNT(*) as total FROM conversations`),
  searchConversations: db.prepare(`
    SELECT c.*, 
           (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id) as message_count
    FROM conversations c
    WHERE c.instagram_username LIKE ? OR c.instagram_user_id LIKE ?
    ORDER BY c.updated_at DESC LIMIT 50
  `),
};

/**
 * Get or create a conversation for an Instagram user.
 */
function getOrCreateConversation(instagramUserId, username = '', language = 'en') {
  let conv = stmts.findConv.get(instagramUserId);

  if (!conv) {
    const id = uuidv4();
    stmts.createConv.run(id, instagramUserId, username, language);
    conv = stmts.getConvById.get(id);
    logger.info(`New conversation created: ${id} for user ${instagramUserId}`);
  } else if (username && !conv.instagram_username) {
    stmts.updateConvUsername.run(username, conv.id);
    conv.instagram_username = username;
  }

  return conv;
}

/**
 * Add a message to the conversation.
 */
function addMessage(conversationId, role, content, confidence = 1.0) {
  stmts.insertMsg.run(conversationId, role, content, confidence);
  // Touch the conversation updated_at
  db.prepare(`UPDATE conversations SET updated_at = datetime('now') WHERE id = ?`).run(conversationId);
}

/**
 * Get full message history for a conversation (for AI context).
 * Returns in chronological order.
 */
function getHistory(conversationId) {
  return stmts.getMessages.all(conversationId);
}

/**
 * Get the last N messages (most recent first, reversed for AI context).
 * Keeps context window manageable for long conversations.
 */
function getRecentHistory(conversationId, limit = 20) {
  const rows = stmts.getRecentMessages.all(conversationId, limit);
  return rows.reverse(); // return chronological order
}

/**
 * Update conversation status.
 */
function updateStatus(conversationId, status, language = null) {
  const conv = stmts.getConvById.get(conversationId);
  if (!conv) return;
  stmts.updateConv.run(status, language || conv.language, conversationId);
  logger.info(`Conversation ${conversationId} status → ${status}`);
}

/**
 * List conversations with pagination.
 */
function listConversations(page = 1, perPage = 20) {
  const offset = (page - 1) * perPage;
  const rows = stmts.listConversations.all(perPage, offset);
  const { total } = stmts.countConversations.get();
  return { conversations: rows, total, page, perPage };
}

/**
 * Search conversations by username or user ID.
 */
function searchConversations(query) {
  const like = `%${query}%`;
  return stmts.searchConversations.all(like, like);
}

/**
 * Get conversation with full message history.
 */
function getConversationDetail(conversationId) {
  const conv = stmts.getConvById.get(conversationId);
  if (!conv) return null;
  const messages = stmts.getMessages.all(conversationId);
  return { ...conv, messages };
}

/**
 * Get active conversation count (for dashboard stats).
 */
function getStats() {
  const active = db.prepare(`SELECT COUNT(*) as c FROM conversations WHERE status = 'active'`).get().c;
  const handedOff = db.prepare(`SELECT COUNT(*) as c FROM conversations WHERE status = 'handed_off'`).get().c;
  const closed = db.prepare(`SELECT COUNT(*) as c FROM conversations WHERE status = 'closed'`).get().c;
  const totalMessages = db.prepare(`SELECT COUNT(*) as c FROM messages`).get().c;
  const totalLeads = db.prepare(`SELECT COUNT(*) as c FROM leads`).get().c;
  const todayMessages = db.prepare(`
    SELECT COUNT(*) as c FROM messages WHERE created_at >= date('now')
  `).get().c;
  const todayLeads = db.prepare(`
    SELECT COUNT(*) as c FROM leads WHERE created_at >= date('now')
  `).get().c;

  return {
    conversations: { active, handedOff, closed, total: active + handedOff + closed },
    messages: { total: totalMessages, today: todayMessages },
    leads: { total: totalLeads, today: todayLeads },
  };
}

module.exports = {
  getOrCreateConversation,
  addMessage,
  getHistory,
  getRecentHistory,
  updateStatus,
  listConversations,
  searchConversations,
  getConversationDetail,
  getStats,
};
