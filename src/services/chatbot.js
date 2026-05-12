/**
 * src/services/chatbot.js – Core chatbot orchestrator
 *
 * This is the brain: it receives an incoming DM, orchestrates the
 * conversation lookup, AI generation, lead extraction, handoff checks,
 * and reply sending.
 */
const config = require('../../config');
const logger = require('../utils/logger');
const instagram = require('./instagram');
const deepseek = require('./deepseek');
const conversation = require('./conversation');
const leadsService = require('./leads');
const googleSheets = require('./googleSheets');
const db = require('../database/db');

// In-flight request tracking to handle concurrency
const activeRequests = new Map();

/**
 * Process an incoming Instagram DM message end-to-end.
 */
async function handleIncomingMessage(incomingMsg) {
  const { senderId, text, messageId } = incomingMsg;

  // Dedupe: skip if we're already processing a message from this sender
  if (activeRequests.has(senderId)) {
    logger.debug(`Skipping duplicate request from ${senderId} — already processing`);
    return;
  }
  activeRequests.set(senderId, Date.now());

  try {
    logger.info(`🔄 Processing message from ${senderId}: "${text.substring(0, 100)}"`);

    // 1. Show typing indicator immediately
    await instagram.sendTypingIndicator(senderId);
    logger.debug('Step 1: Typing indicator sent');

    // 2. Fetch user profile (for username)
    const profile = await instagram.getUserProfile(senderId);
    const username = profile.username || profile.name || '';
    logger.debug(`Step 2: Profile fetched — username: "${username}"`);

    // 3. Get or create conversation
    const conv = conversation.getOrCreateConversation(senderId, username);
    logger.debug(`Step 3: Conversation ${conv.id} (status: ${conv.status})`);

    // 4. Check if conversation is handed off to human
    if (conv.status === 'handed_off') {
      logger.info(`Conversation ${conv.id} is handed off — skipping AI reply`);
      return;
    }

    // 5. Store the incoming user message
    conversation.addMessage(conv.id, 'user', text);
    logger.debug('Step 5: User message stored');

    // 6. Load conversation history (last 20 messages for context)
    const history = conversation.getRecentHistory(conv.id, 20);
    const aiMessages = history.map(m => ({
      role: m.role === 'human_agent' ? 'assistant' : m.role,
      content: m.content,
    }));
    logger.debug(`Step 6: Loaded ${aiMessages.length} messages for context`);

    // 7. Load the active system prompt
    const systemPrompt = getActiveSystemPrompt();
    logger.debug(`Step 7: System prompt loaded (${systemPrompt.length} chars)`);

    // 8. Load settings for prompt building
    const settings = getSettings();
    const finalPrompt = deepseek.buildSystemPrompt(systemPrompt, {
      brandName: settings.brand_name,
      multilingualEnabled: settings.multilingual_enabled === 'true',
    });

    // 9. Generate AI reply
    logger.debug('Step 9: Calling DeepSeek AI...');
    const aiResult = await deepseek.generateReply(aiMessages, finalPrompt);
    logger.info(`Step 9: AI replied in ${aiResult.latency}ms (confidence: ${aiResult.confidence.toFixed(2)}, lang: ${aiResult.language})`);

    // 10. Check handoff conditions
    if (aiResult.handoffNeeded || aiResult.confidence < config.bot.handoffThreshold) {
      conversation.updateStatus(conv.id, 'handed_off', aiResult.language);
      conversation.addMessage(conv.id, 'system',
        `⚠️ Handoff triggered (confidence: ${aiResult.confidence.toFixed(2)}). Reason: ${aiResult.handoffNeeded ? 'AI flagged' : 'Low confidence'}`
      );

      // Send a polite message to the user
      const handoffMsg = getHandoffMessage(aiResult.language);
      await instagram.sendTextMessage(senderId, handoffMsg);
      conversation.addMessage(conv.id, 'assistant', handoffMsg, aiResult.confidence);

      logger.info(`Conversation ${conv.id} handed off to human (confidence: ${aiResult.confidence})`);
      return;
    }

    // 11. Store the AI reply
    conversation.addMessage(conv.id, 'assistant', aiResult.reply, aiResult.confidence);

    // 12. Update conversation language
    if (aiResult.language !== conv.language) {
      conversation.updateStatus(conv.id, 'active', aiResult.language);
    }

    // 13. Send the reply to Instagram
    logger.debug(`Step 13: Sending reply to Instagram (${aiResult.reply.length} chars)...`);
    await instagram.sendTextMessage(senderId, aiResult.reply);
    logger.info(`✅ Reply sent to ${senderId}: "${aiResult.reply.substring(0, 100)}..."`);

    // 14. Process lead data if extracted
    if (aiResult.leadData) {
      const leadId = leadsService.saveLead({
        conversationId: conv.id,
        instagramUserId: senderId,
        instagramUsername: username,
        ...aiResult.leadData,
      });

      // Async sync to Google Sheets (non-blocking)
      const lead = { id: leadId, ...aiResult.leadData, instagram_user_id: senderId, instagram_username: username, conversation_id: conv.id };
      googleSheets.appendLead(lead).catch(err => {
        logger.error(`Sheets sync failed for lead ${leadId}: ${err.message}`);
      });

      logger.info(`Lead captured from conversation ${conv.id}: ${JSON.stringify(aiResult.leadData)}`);
    }

    logger.info(`Processed message from ${senderId} in ${aiResult.latency}ms (confidence: ${aiResult.confidence})`);

  } catch (err) {
    logger.error(`❌ Error processing message from ${senderId}: ${err.message}\n${err.stack}`);

    // Try to send a fallback message
    try {
      await instagram.sendTextMessage(senderId,
        "I'm sorry, I'm having a brief technical difficulty. A team member will follow up with you shortly! 🙏"
      );
    } catch (sendErr) {
      logger.error(`Failed to send fallback message: ${sendErr.message}`);
    }
  } finally {
    activeRequests.delete(senderId);
  }
}

/**
 * Get the active system prompt from the database.
 */
function getActiveSystemPrompt() {
  const row = db.prepare('SELECT content FROM system_prompts WHERE is_active = 1 LIMIT 1').get();
  return row?.content || 'You are a helpful Instagram business assistant.';
}

/**
 * Get all settings as a key-value object.
 */
function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = {};
  for (const row of rows) {
    settings[row.key] = row.value;
  }
  return settings;
}

/**
 * Get a handoff message in the appropriate language.
 */
function getHandoffMessage(language) {
  const messages = {
    en: "Thanks for your message! I'm connecting you with a team member who can help you better. They'll be with you shortly! 🙏",
    es: "¡Gracias por tu mensaje! Te estoy conectando con un miembro del equipo que podrá ayudarte mejor. ¡Estará contigo en breve! 🙏",
    fr: "Merci pour votre message ! Je vous mets en contact avec un membre de l'équipe qui pourra mieux vous aider. Il sera avec vous sous peu ! 🙏",
    de: "Danke für Ihre Nachricht! Ich verbinde Sie mit einem Teammitglied, das Ihnen besser helfen kann. Es wird sich in Kürze bei Ihnen melden! 🙏",
    pt: "Obrigado pela sua mensagem! Estou te conectando com um membro da equipe que pode te ajudar melhor. Eles estarão com você em breve! 🙏",
    ar: "شكراً لرسالتك! سأقوم بتوصيلك بأحد أعضاء الفريق الذي يمكنه مساعدتك بشكل أفضل. سيكون معك قريباً! 🙏",
    zh: "感谢您的消息！我正在为您联系一位团队成员，他们可以更好地帮助您。他们很快就会与您联系！🙏",
    ja: "メッセージありがとうございます！より良いサポートができるチームメンバーにおつなぎします。すぐにご連絡いたします！🙏",
  };
  return messages[language] || messages.en;
}

/**
 * Manually send a reply as a human agent.
 */
async function sendHumanReply(conversationId, text) {
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversationId);
  if (!conv) throw new Error('Conversation not found');

  await instagram.sendTextMessage(conv.instagram_user_id, text);
  conversation.addMessage(conversationId, 'human_agent', text);

  logger.info(`Human agent replied in conversation ${conversationId}`);
  return true;
}

/**
 * Resume AI handling for a handed-off conversation.
 */
function resumeAI(conversationId) {
  conversation.updateStatus(conversationId, 'active');
  conversation.addMessage(conversationId, 'system', '🤖 AI handling resumed');
}

/**
 * Get number of active concurrent threads.
 */
function getActiveConcurrentCount() {
  return activeRequests.size;
}

module.exports = {
  handleIncomingMessage,
  getActiveSystemPrompt,
  getSettings,
  sendHumanReply,
  resumeAI,
  getActiveConcurrentCount,
};
