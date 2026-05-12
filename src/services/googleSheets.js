/**
 * src/services/googleSheets.js – Google Sheets lead export
 *
 * Uses a service account to append lead rows to a configured spreadsheet.
 * Falls back gracefully if credentials aren't set up yet.
 */
const { google } = require('googleapis');
const path = require('path');
const fs = require('fs');
const config = require('../../config');
const logger = require('../utils/logger');
const leadsService = require('./leads');

let sheetsClient = null;
let isConfigured = false;

/**
 * Initialise the Google Sheets client once.
 */
function init() {
  const credPath = path.resolve(config.google.credentialsPath);

  if (!fs.existsSync(credPath)) {
    logger.warn('Google credentials file not found — Sheets integration disabled. Place your service-account JSON at: ' + credPath);
    return false;
  }

  if (!config.google.sheetId || config.google.sheetId === 'your-google-sheet-id') {
    logger.warn('GOOGLE_SHEET_ID not configured — Sheets integration disabled.');
    return false;
  }

  try {
    const auth = new google.auth.GoogleAuth({
      keyFile: credPath,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });

    sheetsClient = google.sheets({ version: 'v4', auth });
    isConfigured = true;
    logger.info('Google Sheets integration initialised');
    return true;
  } catch (err) {
    logger.error('Failed to init Google Sheets: ' + err.message);
    return false;
  }
}

/**
 * Append a single lead row to the spreadsheet.
 */
async function appendLead(lead) {
  if (!isConfigured) return false;

  try {
    await sheetsClient.spreadsheets.values.append({
      spreadsheetId: config.google.sheetId,
      range: 'Leads!A:J',
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody: {
        values: [[
          lead.id,
          lead.instagram_user_id || lead.instagramUserId || '',
          lead.instagram_username || lead.instagramUsername || '',
          lead.full_name || lead.fullName || '',
          lead.email || '',
          lead.phone || '',
          lead.interest || '',
          lead.notes || '',
          lead.conversation_id || lead.conversationId || '',
          lead.created_at || new Date().toISOString(),
        ]],
      },
    });

    logger.info(`Lead ${lead.id} appended to Google Sheet`);
    return true;
  } catch (err) {
    logger.error(`Google Sheets append failed: ${err.message}`);
    return false;
  }
}

/**
 * Ensure the sheet has headers. Run once during setup.
 */
async function ensureHeaders() {
  if (!isConfigured) return false;

  try {
    const { data } = await sheetsClient.spreadsheets.values.get({
      spreadsheetId: config.google.sheetId,
      range: 'Leads!A1:J1',
    });

    if (!data.values || data.values.length === 0) {
      await sheetsClient.spreadsheets.values.update({
        spreadsheetId: config.google.sheetId,
        range: 'Leads!A1:J1',
        valueInputOption: 'RAW',
        requestBody: {
          values: [['ID', 'Instagram User ID', 'Username', 'Full Name', 'Email', 'Phone', 'Interest', 'Notes', 'Conversation ID', 'Date']],
        },
      });
      logger.info('Sheet headers created');
    }
    return true;
  } catch (err) {
    logger.error(`Failed to ensure headers: ${err.message}`);
    return false;
  }
}

/**
 * Sync all unexported leads to the sheet.
 */
async function syncUnexportedLeads() {
  if (!isConfigured) return { synced: 0, failed: 0 };

  const leads = leadsService.getUnexportedLeads();
  let synced = 0;
  let failed = 0;

  for (const lead of leads) {
    const ok = await appendLead(lead);
    if (ok) {
      leadsService.markAsExported(lead.id);
      synced++;
    } else {
      failed++;
    }
  }

  if (synced > 0) logger.info(`Synced ${synced} leads to Google Sheets`);
  return { synced, failed };
}

/**
 * Check if Google Sheets is properly configured.
 */
function isReady() {
  return isConfigured;
}

module.exports = {
  init,
  appendLead,
  ensureHeaders,
  syncUnexportedLeads,
  isReady,
};
