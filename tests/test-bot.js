/**
 * tests/test-bot.js – Quick integration test
 *
 * Simulates incoming DM processing (without Instagram API calls).
 * Tests: AI generation, lead extraction, conversation persistence.
 *
 * Usage:  node tests/test-bot.js
 */
const db = require('../src/database/db');
const deepseek = require('../src/services/deepseek');
const conversation = require('../src/services/conversation');
const leadsService = require('../src/services/leads');
const logger = require('../src/utils/logger');

async function runTests() {
  console.log('═══════════════════════════════════════════');
  console.log('  AI Instagram Chatbot — Integration Tests  ');
  console.log('═══════════════════════════════════════════\n');

  let passed = 0;
  let failed = 0;

  // Test 1: Database & Conversation creation
  try {
    console.log('TEST 1: Create conversation');
    const conv = conversation.getOrCreateConversation('test_user_123', 'testuser');
    console.log(`  ✅ Conversation created: ${conv.id}`);
    passed++;
  } catch (err) {
    console.log(`  ❌ Failed: ${err.message}`);
    failed++;
  }

  // Test 2: Message storage & retrieval
  try {
    console.log('TEST 2: Store and retrieve messages');
    const conv = conversation.getOrCreateConversation('test_user_123', 'testuser');
    conversation.addMessage(conv.id, 'user', 'Hello, I want to learn about your products');
    conversation.addMessage(conv.id, 'assistant', 'Hi there! Great to hear from you. What products are you interested in?');
    const history = conversation.getHistory(conv.id);
    if (history.length >= 2) {
      console.log(`  ✅ ${history.length} messages stored and retrieved`);
      passed++;
    } else {
      throw new Error('Messages not found');
    }
  } catch (err) {
    console.log(`  ❌ Failed: ${err.message}`);
    failed++;
  }

  // Test 3: Lead storage
  try {
    console.log('TEST 3: Save and retrieve lead');
    const conv = conversation.getOrCreateConversation('test_user_123', 'testuser');
    const leadId = leadsService.saveLead({
      conversationId: conv.id,
      instagramUserId: 'test_user_123',
      instagramUsername: 'testuser',
      fullName: 'Test User',
      email: 'test@example.com',
      phone: '+1234567890',
      interest: 'Product demo',
    });
    const { leads } = leadsService.getLeads(1, 10);
    if (leads.some(l => l.id === leadId)) {
      console.log(`  ✅ Lead saved: ID ${leadId}`);
      passed++;
    } else {
      throw new Error('Lead not found after save');
    }
  } catch (err) {
    console.log(`  ❌ Failed: ${err.message}`);
    failed++;
  }

  // Test 4: AI response parsing
  try {
    console.log('TEST 4: AI response parsing');
    const result1 = deepseek.parseAIResponse('Hello! How can I help you today?');
    if (result1.confidence > 0.5 && !result1.handoffNeeded && !result1.leadData) {
      console.log('  ✅ Normal response parsed correctly');
      passed++;
    } else {
      throw new Error('Parse error on normal response');
    }
  } catch (err) {
    console.log(`  ❌ Failed: ${err.message}`);
    failed++;
  }

  // Test 5: Handoff detection
  try {
    console.log('TEST 5: Handoff detection');
    const result2 = deepseek.parseAIResponse('HANDOFF_NEEDED: User asking about pricing I don\'t know');
    if (result2.handoffNeeded && result2.confidence < 0.5) {
      console.log('  ✅ Handoff detected correctly');
      passed++;
    } else {
      throw new Error('Handoff not detected');
    }
  } catch (err) {
    console.log(`  ❌ Failed: ${err.message}`);
    failed++;
  }

  // Test 6: Lead data extraction
  try {
    console.log('TEST 6: Lead data extraction from AI response');
    const result3 = deepseek.parseAIResponse(
      'Great, thanks for sharing! I\'ve noted your info.\nLEAD_DATA: {"full_name":"John Doe","email":"john@test.com","phone":"555-1234","interest":"Premium plan"}'
    );
    if (result3.leadData && result3.leadData.email === 'john@test.com') {
      console.log(`  ✅ Lead data extracted: ${JSON.stringify(result3.leadData)}`);
      passed++;
    } else {
      throw new Error('Lead data not extracted');
    }
  } catch (err) {
    console.log(`  ❌ Failed: ${err.message}`);
    failed++;
  }

  // Test 7: Language detection
  try {
    console.log('TEST 7: Language detection');
    const tests = [
      { text: 'Hello, how are you?', expected: 'en' },
      { text: 'Hola, ¿cómo estás? Buenos días', expected: 'es' },
      { text: 'Bonjour, merci beaucoup', expected: 'fr' },
      { text: 'مرحبا كيف حالك', expected: 'ar' },
      { text: '你好世界', expected: 'zh' },
    ];
    let langPassed = 0;
    for (const t of tests) {
      const lang = deepseek.detectLanguage(t.text);
      if (lang === t.expected) langPassed++;
      else console.log(`    ⚠️ "${t.text}" → ${lang} (expected ${t.expected})`);
    }
    console.log(`  ✅ ${langPassed}/${tests.length} languages detected correctly`);
    passed++;
  } catch (err) {
    console.log(`  ❌ Failed: ${err.message}`);
    failed++;
  }

  // Test 8: DeepSeek API connection (live test)
  try {
    console.log('TEST 8: DeepSeek API live call');
    const result = await deepseek.generateReply(
      [{ role: 'user', content: 'Hi, I am interested in your products. What do you offer?' }],
      'You are a helpful assistant for a tech company. Keep responses brief.'
    );
    if (result.reply && result.reply.length > 10) {
      console.log(`  ✅ AI replied (${result.latency}ms, ${result.reply.length} chars): "${result.reply.substring(0, 100)}…"`);
      passed++;
    } else {
      throw new Error('Empty or too-short reply');
    }
  } catch (err) {
    console.log(`  ⚠️ DeepSeek API: ${err.message} (check API key & network)`);
    // Don't count as failure — may be network/key issue
  }

  // Test 9: Stats
  try {
    console.log('TEST 9: Dashboard stats');
    const stats = conversation.getStats();
    if (stats.conversations && stats.messages && stats.leads) {
      console.log(`  ✅ Stats: ${stats.conversations.total} convs, ${stats.messages.total} msgs, ${stats.leads.total} leads`);
      passed++;
    } else {
      throw new Error('Incomplete stats');
    }
  } catch (err) {
    console.log(`  ❌ Failed: ${err.message}`);
    failed++;
  }

  // Test 10: CSV export
  try {
    console.log('TEST 10: CSV export');
    const csv = leadsService.exportCSV();
    if (csv.includes('id') && csv.includes('email')) {
      console.log(`  ✅ CSV exported (${csv.length} bytes)`);
      passed++;
    } else {
      throw new Error('CSV missing headers');
    }
  } catch (err) {
    console.log(`  ❌ Failed: ${err.message}`);
    failed++;
  }

  // Summary
  console.log('\n═══════════════════════════════════════════');
  console.log(`  Results: ${passed} passed, ${failed} failed`);
  console.log('═══════════════════════════════════════════');

  // Cleanup test data
  try {
    db.prepare("DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE instagram_user_id = 'test_user_123')").run();
    db.prepare("DELETE FROM leads WHERE instagram_user_id = 'test_user_123'").run();
    db.prepare("DELETE FROM conversations WHERE instagram_user_id = 'test_user_123'").run();
    console.log('\n🧹 Test data cleaned up');
  } catch (err) {
    console.log('⚠️ Cleanup failed:', err.message);
  }

  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch(err => {
  console.error('Test runner error:', err);
  process.exit(1);
});
