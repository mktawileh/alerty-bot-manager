// A minimal, secure, single-file Node.js Telegram bot bridge
// ==========================================================
require('dotenv').config();
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const TelegramBot = require('node-telegram-bot-api');
const crypto = require('crypto');

// --- 1. CONFIGURATION ---
// IMPORTANT: Use environment variables for security. Do NOT hardcode these values.
const PORT = process.env.PORT || 3000;
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const DB_FILE = './topics.db';

// Basic validation to ensure the bot token is provided
if (!TELEGRAM_BOT_TOKEN) {
  console.error('FATAL ERROR: TELEGRAM_BOT_TOKEN environment variable is not set.');
  process.exit(1);
}

// --- 2. DATABASE SETUP ---
// Connect to the SQLite database. It will be created if it doesn't exist.
const db = new sqlite3.Database(DB_FILE, (err) => {
  if (err) {
    console.error('Error opening database:', err.message);
    process.exit(1);
  }
  console.log('✅ Connected to the SQLite database.');
});

// Create the 'topics' table if it doesn't already exist.
db.serialize(() => {
  // Added message_thread_id column to store the specific topic ID
  db.run(`
    CREATE TABLE IF NOT EXISTS topics (
      topic_name TEXT PRIMARY KEY NOT NULL,
      chat_id TEXT NOT NULL,
      message_thread_id INTEGER,
      api_key TEXT NOT NULL UNIQUE
    )
  `, (err) => {
    if (err) {
      console.error('Error creating table:', err.message);
      return;
    }
    console.log("✅ 'topics' table is ready.");
    
    // Attempt to add the new column to support migration from an older version of the bot
    db.run('ALTER TABLE topics ADD COLUMN message_thread_id INTEGER', (alterErr) => {
      if (alterErr && !alterErr.message.includes('duplicate column name')) {
          console.error('Error altering table:', alterErr.message);
      } else if (!alterErr) {
          console.log("✅ 'topics' table has been updated with message_thread_id column.");
      }
    });
  });
});


// --- 3. TELEGRAM BOT INITIALIZATION ---
const bot = new TelegramBot(TELEGRAM_BOT_TOKEN, { polling: true });
console.log('🤖 Telegram bot is running...');

// Helper command: /getid
bot.onText(/\/getid/, (msg) => {
  const chatId = msg.chat.id;
  let response = `This chat's ID is: \`${chatId}\`\nChat Type: \`${msg.chat.type}\``;
  
  // Also show the topic ID if present
  if (msg.message_thread_id) {
    response += `\nTopic (Thread) ID: \`${msg.message_thread_id}\``;
  }
  
  bot.sendMessage(chatId, response, { parse_mode: 'Markdown', message_thread_id: msg.message_thread_id });
});

// Automated Topic Registration
bot.onText(/\/register\s+(\S+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id;
  const topicName = match[1];
  // Capture the thread ID from the message context
  const messageThreadId = msg.message_thread_id; 

  if (msg.chat.type !== 'supergroup') {
    return bot.sendMessage(chatId, '⚠️ This bot can only be registered in a **supergroup** chat.');
  }

  try {
    const chatMember = await bot.getChatMember(chatId, userId);
    const isAdmin = ['creator', 'administrator'].includes(chatMember.status);

    if (!isAdmin) {
      return bot.sendMessage(chatId, `⚠️ Only group admins can register a new topic.`, { message_thread_id: messageThreadId });
    }

    const newApiKey = crypto.randomBytes(32).toString('hex');
    // Use INSERT OR REPLACE to allow easy updates, and save the thread ID
    const sql = 'INSERT OR REPLACE INTO topics (topic_name, chat_id, message_thread_id, api_key) VALUES (?, ?, ?, ?)';
    
    db.run(sql, [topicName, chatId, messageThreadId, newApiKey], function(err) {
      if (err) {
        console.error('Database error on topic insert/replace:', err);
        return bot.sendMessage(chatId, 'Failed to register the topic due to a database error.', { message_thread_id: messageThreadId });
      }

      let confirmationText = `✅ Topic \`${topicName}\` has been successfully registered for this group's "General" chat!`;
      if (messageThreadId) {
        confirmationText = `✅ Topic \`${topicName}\` has been successfully registered for this specific sub-topic!`;
      }
      
      bot.sendMessage(chatId, confirmationText, { parse_mode: 'Markdown', message_thread_id: messageThreadId });
      
      const privateMessage = `🔑 Here is your new secret API key for the topic \`${topicName}\`:\n\n\`\`\`\n${newApiKey}\n\`\`\`\n\nThis key has replaced any old key for this topic name. Keep it safe!`;

      bot.sendMessage(userId, privateMessage, { parse_mode: 'Markdown' }).catch(error => {
        console.error(`Failed to send DM to user ${userId}:`, error.message);
        bot.sendMessage(chatId, `Could not send the API key to you, @${msg.from.username}. Please make sure you have started a chat with me privately so I can send you messages.`, { message_thread_id: messageThreadId });
      });
    });
  } catch (error) {
    console.error('Error during registration process:', error);
    bot.sendMessage(chatId, 'An unexpected error occurred. Please check the bot logs.', { message_thread_id: messageThreadId });
  }
});


// --- 4. EXPRESS SERVER SETUP ---
const app = express();
app.use(express.json());

// --- 5. API ENDPOINT ---
app.post('/topic/:topicName', (req, res) => {
  const { topicName } = req.params;
  const clientApiKey = req.header('X-API-KEY');
  const { message } = req.body;

  if (!clientApiKey) {
    return res.status(401).json({ error: 'Unauthorized: Missing X-API-KEY header.' });
  }
  if (!message || typeof message !== 'string' || message.trim() === '') {
    return res.status(400).json({ error: 'Bad Request: "message" field is missing or empty.' });
  }

  // Select the message_thread_id as well
  const sql = 'SELECT chat_id, message_thread_id, api_key FROM topics WHERE topic_name = ?';
  db.get(sql, [topicName], (err, row) => {
    if (err) {
      console.error('Database query error:', err.message);
      return res.status(500).json({ error: 'Internal Server Error' });
    }
    if (!row) {
      return res.status(404).json({ error: 'Not Found: Topic does not exist.' });
    }

    const storedKeyBuffer = Buffer.from(row.api_key);
    const clientKeyBuffer = Buffer.from(clientApiKey);

    if (storedKeyBuffer.length !== clientKeyBuffer.length || !crypto.timingSafeEqual(storedKeyBuffer, clientKeyBuffer)) {
      return res.status(401).json({ error: 'Unauthorized: Invalid API Key.' });
    }

    // Function to send message, allowing for retry on group migration
    const sendMessageToTelegram = (chatId, threadId) => {
      const options = { parse_mode: 'Markdown' };
      if (threadId) {
        options.message_thread_id = threadId;
      }

      bot.sendMessage(chatId, message, options)
        .then(() => {
          console.log(`✅ Message sent to topic '${topicName}' (Chat ID: ${chatId}, Thread ID: ${threadId || 'General'})`);
          if (!res.headersSent) {
            res.status(200).json({ success: true, message: 'Message sent successfully.' });
          }
        })
        .catch((error) => {
          const errorBody = error.response && error.response.body;
          // SELF-HEALING: Check for the specific supergroup migration error
          if (errorBody && errorBody.error_code === 400 && errorBody.parameters && errorBody.parameters.migrate_to_chat_id) {
            const newChatId = errorBody.parameters.migrate_to_chat_id;
            console.warn(`⚠️ Group for topic '${topicName}' upgraded to supergroup. Updating chat_id from ${chatId} to ${newChatId}.`);
            
            // Update the database with the new chat_id
            db.run('UPDATE topics SET chat_id = ? WHERE topic_name = ?', [newChatId, topicName], (updateErr) => {
              if (updateErr) {
                console.error('DB update failed after migration:', updateErr.message);
                if (!res.headersSent) res.status(500).json({ error: 'Internal Server Error during chat_id migration.' });
                return;
              }
              // Retry sending the message to the new supergroup ID
              console.log(`Retrying message to new chat_id: ${newChatId}`);
              sendMessageToTelegram(newChatId, threadId);
            });
          } else {
            console.error('Telegram API Error:', errorBody ? errorBody : error.message);
            if (!res.headersSent) res.status(502).json({ error: 'Bad Gateway: Failed to send message via Telegram API.' });
          }
        });
    };

    // Initial message send attempt
    sendMessageToTelegram(row.chat_id, row.message_thread_id);
  });
});

// --- 6. START THE SERVER ---
app.listen(PORT, () => {
  console.log(`🚀 HTTP server listening on http://localhost:${PORT}`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  db.close((err) => {
    if (err) {
      console.error(err.message);
    }
    console.log('\nSQLite database connection closed.');
    process.exit(0);
  });
});
