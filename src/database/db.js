/**
 * src/database/db.js – Singleton database connection
 */
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const { createDatabase, DB_PATH, DATA_DIR } = require('./setup');

// Auto-create DB if it doesn't exist
if (!fs.existsSync(DB_PATH)) {
  createDatabase();
}

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

module.exports = db;
