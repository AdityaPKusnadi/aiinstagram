/**
 * config/index.js – Centralised configuration loader
 * Reads .env values once and exports typed helpers.
 */
require('dotenv').config();

module.exports = {
  port: parseInt(process.env.PORT, 10) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  appSecret: process.env.APP_SECRET || 'default-secret',

  // Meta / Instagram
  meta: {
    verifyToken: process.env.META_VERIFY_TOKEN,
    pageAccessToken: process.env.META_PAGE_ACCESS_TOKEN,
    appSecret: process.env.META_APP_SECRET,
    instagramAccountId: process.env.INSTAGRAM_ACCOUNT_ID,
  },

  // DeepSeek AI
  deepseek: {
    apiKey: process.env.DEEPSEEK_API_KEY,
    baseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
    model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
    maxReplyTokens: parseInt(process.env.MAX_REPLY_TOKENS, 10) || 500,
  },

  // Google Sheets
  google: {
    sheetId: process.env.GOOGLE_SHEET_ID,
    credentialsPath: process.env.GOOGLE_CREDENTIALS_PATH || './config/google-credentials.json',
  },

  // Chatbot behaviour
  bot: {
    handoffThreshold: parseFloat(process.env.HANDOFF_CONFIDENCE_THRESHOLD) || 0.4,
    defaultLanguage: process.env.DEFAULT_LANGUAGE || 'en',
    multilingualEnabled: process.env.MULTILINGUAL_ENABLED === 'true',
  },

  // Admin dashboard
  admin: {
    username: process.env.ADMIN_USERNAME || 'admin',
    password: process.env.ADMIN_PASSWORD || 'change-me-now',
  },
};
