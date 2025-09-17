# Alerty Bot Manager

[](https://nodejs.org/)
[](https://opensource.org/licenses/MIT)

Alerty Bot Manager is a minimal, secure, and self-hosted Telegram bot that acts as a bridge between your services and your Telegram groups. It allows you to create secure API endpoints to send messages to specific topics within your Telegram supergroups, all managed with simple in-chat commands.

It's designed to be a single-file, easy-to-deploy solution for developers and teams who need a reliable notification system without relying on third-party services.

-----

## Features

  * **Secure Endpoints**: Each registered topic gets a unique, securely generated API key.
  * **Topic-Aware Messaging**: Send messages directly to sub-topics within a Telegram supergroup, not just the "General" chat.
  * **Simple, In-Chat Setup**: No manual database editing required. Group admins can register new topics with a single `/register` command.
  * **Self-Healing**: Automatically handles Telegram's group-to-supergroup upgrades without any downtime or manual intervention.
  * **Minimal & Lightweight**: Built with Node.js and SQLite in a single file with minimal dependencies, making it easy to understand and deploy.
  * **Markdown Support**: Send richly formatted messages using Telegram's MarkdownV2 syntax.

-----

## Prerequisites

Before you begin, ensure you have the following:

  * **Node.js** (v16.x or newer)
  * **A Telegram Bot Token**: If you don't have one, create a new bot by talking to [@BotFather](https://t.me/BotFather) on Telegram.

-----

## 🚀 Setup and Installation

### 1\. Clone the Repository

```bash
git clone https://github.com/your-username/alerty-bot-manager.git
cd alerty-bot-manager
```

### 2\. Install Dependencies

```bash
npm install
```

### 3\. Create Environment File

Create a `.env` file in the root of the project and add your Telegram bot token.

```env
# .env file

# Get this from @BotFather on Telegram
TELEGRAM_BOT_TOKEN="123456:ABC-DEF1234ghIkl-zyx57W2v1u123456789"

# Optional: The port for the HTTP server to listen on
PORT=3000
```

### 4\. Run the Bot

```bash
node bot.js
```

If everything is correct, you'll see a confirmation that the bot and HTTP server are running:

```
🤖 Telegram bot is running...
🚀 HTTP server listening on http://localhost:3000
✅ Connected to the SQLite database.
✅ 'topics' table is ready.
```

-----

## ⚙️ Usage Workflow

Setting up a new notification channel is done entirely within Telegram.

### Step 1: Add the Bot to a Supergroup

Add your bot to the desired Telegram supergroup and **promote it to an administrator**. This allows it to see messages and perform actions.

### Step 2: Register a Topic

Navigate to the specific sub-topic where you want notifications to be sent (or stay in "General"). As a group admin, run the `/register` command with a unique, URL-friendly name for your topic.

```
/register dev-alerts
```

The bot will confirm the registration in the chat.

### Step 3: Get Your API Key

The bot will send you a **private message (DM)** containing the unique API key for the topic you just registered.

> **Note**: You must have a conversation started with the bot privately for it to be able to DM you.

### Step 4: Send a Test Message

You can now send messages to the endpoint using a tool like `curl`.

```bash
curl -X POST http://localhost:3000/topic/dev-alerts \
-H "Content-Type: application/json" \
-H "X-API-KEY: your_secret_api_key_from_the_bot_dm" \
-d '{
  "message": "*🚨 New Alert!* \n\nServer `srv-prod-01` is experiencing high CPU usage."
}'
```

The message will instantly appear in the correct topic within your Telegram group.

-----

## API Endpoint

### `POST /topic/:topicName`

Sends a message to the registered topic.

  * **Headers**:
      * `Content-Type: application/json`
      * `X-API-KEY: <your_secret_api_key>`
  * **Body**:
      * A JSON object with a single `message` key. The value supports Telegram's Markdown syntax.

**Example Body:**

```json
{
  "message": "✅ *Deployment Successful*\n\nVersion `v1.2.3` has been deployed to production."
}
```

-----

## Bot Commands

  * `/register <topic_name>`: (Admin-only) Registers the current group and topic, generating a new API key.
  * `/getid`: A helper command to get the current `chat_id` and `message_thread_id`.

-----

## 🛠️ Technology Stack

  * **Backend**: Node.js, Express.js
  * **Database**: SQLite3
  * **Telegram API**: `node-telegram-bot-api`

-----

## License

This project is licensed under the MIT License. See the `LICENSE` file for details.
