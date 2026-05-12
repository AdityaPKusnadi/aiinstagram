/**
 * src/services/leads.js – Lead capture and management
 *
 * Stores extracted lead data from AI conversations
 * and handles export to Google Sheets / CSV.
 */
const db = require('../database/db');
const logger = require('../utils/logger');

const stmts = {
  insertLead: db.prepare(`
    INSERT INTO leads (conversation_id, instagram_user_id, instagram_username, full_name, email, phone, interest, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `),
  getLeads: db.prepare(`
    SELECT * FROM leads ORDER BY created_at DESC LIMIT ? OFFSET ?
  `),
  countLeads: db.prepare(`SELECT COUNT(*) as total FROM leads`),
  getUnexported: db.prepare(`SELECT * FROM leads WHERE exported = 0 ORDER BY created_at ASC`),
  markExported: db.prepare(`UPDATE leads SET exported = 1 WHERE id = ?`),
  getLeadById: db.prepare(`SELECT * FROM leads WHERE id = ?`),
  deleteLead: db.prepare(`DELETE FROM leads WHERE id = ?`),
  searchLeads: db.prepare(`
    SELECT * FROM leads
    WHERE full_name LIKE ? OR email LIKE ? OR phone LIKE ? OR interest LIKE ?
    ORDER BY created_at DESC LIMIT 50
  `),
};

/**
 * Save a new lead extracted from conversation.
 */
function saveLead(data) {
  const result = stmts.insertLead.run(
    data.conversationId || null,
    data.instagramUserId || '',
    data.instagramUsername || '',
    data.fullName || data.full_name || '',
    data.email || '',
    data.phone || '',
    data.interest || '',
    data.notes || ''
  );
  logger.info(`Lead saved: ${result.lastInsertRowid} — ${data.email || data.fullName || data.full_name || 'unknown'}`);
  return result.lastInsertRowid;
}

/**
 * Get leads with pagination.
 */
function getLeads(page = 1, perPage = 20) {
  const offset = (page - 1) * perPage;
  const leads = stmts.getLeads.all(perPage, offset);
  const { total } = stmts.countLeads.get();
  return { leads, total, page, perPage };
}

/**
 * Get all unexported leads (for Google Sheets sync).
 */
function getUnexportedLeads() {
  return stmts.getUnexported.all();
}

/**
 * Mark a lead as exported.
 */
function markAsExported(leadId) {
  stmts.markExported.run(leadId);
}

/**
 * Search leads.
 */
function searchLeads(query) {
  const like = `%${query}%`;
  return stmts.searchLeads.all(like, like, like, like);
}

/**
 * Delete a lead.
 */
function deleteLead(leadId) {
  stmts.deleteLead.run(leadId);
}

/**
 * Export all leads as CSV string.
 */
function exportCSV() {
  const allLeads = db.prepare('SELECT * FROM leads ORDER BY created_at DESC').all();
  const headers = ['id', 'conversation_id', 'instagram_user_id', 'instagram_username', 'full_name', 'email', 'phone', 'interest', 'notes', 'created_at'];
  const rows = allLeads.map(l => headers.map(h => `"${(l[h] || '').toString().replace(/"/g, '""')}"`).join(','));
  return [headers.join(','), ...rows].join('\n');
}

module.exports = {
  saveLead,
  getLeads,
  getUnexportedLeads,
  markAsExported,
  searchLeads,
  deleteLead,
  exportCSV,
};
