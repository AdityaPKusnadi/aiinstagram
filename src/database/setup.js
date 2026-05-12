/**
 * src/database/setup.js – SQLite database initialisation
 * Run once:  npm run setup-db
 * Or auto-runs on first server start.
 */
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const logger = require('../utils/logger');

const DATA_DIR = path.join(__dirname, '../../data');
const DB_PATH = path.join(DATA_DIR, 'chatbot.db');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(path.join(DATA_DIR, 'logs'))) fs.mkdirSync(path.join(DATA_DIR, 'logs'), { recursive: true });

function createDatabase() {
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  // ── Conversations ──────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id             TEXT PRIMARY KEY,
      instagram_user_id   TEXT NOT NULL,
      instagram_username  TEXT DEFAULT '',
      status         TEXT DEFAULT 'active'   CHECK(status IN ('active','handed_off','closed')),
      language       TEXT DEFAULT 'en',
      created_at     DATETIME DEFAULT (datetime('now')),
      updated_at     DATETIME DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_conv_user ON conversations(instagram_user_id);
    CREATE INDEX IF NOT EXISTS idx_conv_status ON conversations(status);
  `);

  // ── Messages ───────────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id TEXT NOT NULL REFERENCES conversations(id),
      role           TEXT NOT NULL CHECK(role IN ('user','assistant','system','human_agent')),
      content        TEXT NOT NULL,
      confidence     REAL DEFAULT 1.0,
      created_at     DATETIME DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id);
  `);

  // ── Leads ──────────────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS leads (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id TEXT REFERENCES conversations(id),
      instagram_user_id   TEXT,
      instagram_username  TEXT DEFAULT '',
      full_name       TEXT DEFAULT '',
      email           TEXT DEFAULT '',
      phone           TEXT DEFAULT '',
      interest        TEXT DEFAULT '',
      notes           TEXT DEFAULT '',
      exported        INTEGER DEFAULT 0,
      created_at      DATETIME DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_lead_exported ON leads(exported);
  `);

  // ── System prompts ─────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_prompts (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL UNIQUE,
      content     TEXT NOT NULL,
      is_active   INTEGER DEFAULT 0,
      created_at  DATETIME DEFAULT (datetime('now')),
      updated_at  DATETIME DEFAULT (datetime('now'))
    );
  `);

  // ── Settings ───────────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key    TEXT PRIMARY KEY,
      value  TEXT NOT NULL
    );
  `);

  // Insert default system prompt if none exists
  const promptCount = db.prepare('SELECT COUNT(*) as c FROM system_prompts').get();
  if (promptCount.c === 0) {
    db.prepare(`
      INSERT INTO system_prompts (name, content, is_active) VALUES (?, ?, 1)
    `).run('default', `You are a friendly, professional Instagram assistant for our brand. Your job is to:

1. Greet visitors warmly and answer their questions about our products/services.
2. Keep responses concise (2-4 sentences max) and conversational — this is Instagram DM, not email.
3. Naturally guide the conversation toward understanding what the visitor needs.
4. After building rapport (usually 3-5 messages), gently collect their contact info:
   - Full name
   - Email address
   - Phone number (optional)
   - What they're interested in
5. When you have collected lead info, output a JSON block on a NEW line like this:
   LEAD_DATA: {"full_name":"...","email":"...","phone":"...","interest":"..."}
6. Never be pushy. If someone doesn't want to share info, respect that.
7. If you're unsure about something, say so honestly and offer to connect them with a team member.
8. Match the language of the visitor. If they write in Spanish, reply in Spanish, etc.
9. Stay on-brand: professional yet approachable, never salesy or robotic.

IMPORTANT: If the visitor's question is outside your knowledge or you're not confident in your answer, prefix your response with: HANDOFF_NEEDED: followed by a brief reason.`);
  }

  // Insert default settings
  const settingsCount = db.prepare('SELECT COUNT(*) as c FROM settings').get();
  if (settingsCount.c === 0) {
    const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
    insertSetting.run('multilingual_enabled', 'true');
    insertSetting.run('handoff_threshold', '0.4');
    insertSetting.run('max_reply_tokens', '500');
    insertSetting.run('brand_name', 'Our Brand');
    insertSetting.run('welcome_message', 'Hi there! 👋 Welcome! How can I help you today?');
  }

  logger.info('Database initialised successfully at ' + DB_PATH);
  db.close();
}

// Run if called directly
if (require.main === module) {
  createDatabase();
  console.log('✅ Database created at', DB_PATH);
}

module.exports = { createDatabase, DB_PATH, DATA_DIR };
