# AI Instagram DM Chatbot

> Fully-automated lead engine that sits on the Instagram Messaging API, detects DMs in real time, and replies with natural AI-generated answers using DeepSeek.

## Architecture

```
┌────────────────────────────────────────────────────┐
│                   Instagram User                    │
│                  sends DM message                   │
└───────────────────────┬────────────────────────────┘
                        ▼
┌────────────────────────────────────────────────────┐
│              Meta Webhook (POST /webhook)           │
│        Validates signature → parses message         │
└───────────────────────┬────────────────────────────┘
                        ▼
┌────────────────────────────────────────────────────┐
│              Chatbot Orchestrator                    │
│  1. Show typing indicator                           │
│  2. Fetch/create conversation                       │
│  3. Load history (last 20 msgs)                     │
│  4. Send to DeepSeek AI                             │
│  5. Parse: confidence, handoff, lead data           │
│  6. Store message + send reply via Graph API        │
│  7. If lead → save to DB + sync Google Sheets       │
│  8. If low confidence → hand off to human           │
└────────────────────────────────────────────────────┘
                        ▼
┌──────────┐    ┌──────────┐    ┌──────────────────┐
│  SQLite  │    │  Google   │    │  Admin Dashboard  │
│    DB    │    │  Sheets   │    │  (port 3000)      │
└──────────┘    └──────────┘    └──────────────────┘
```

## Features

- **Real-time DM processing** via Meta Instagram Messaging API webhooks
- **DeepSeek AI** for context-aware, on-brand replies
- **Multilingual** — auto-detects visitor language and replies accordingly
- **Lead capture** — AI naturally collects name, email, phone, interest
- **Google Sheets sync** — leads auto-exported to a spreadsheet
- **Human handoff** — low-confidence replies escalate to a human agent
- **Admin dashboard** with:
  - Live stats (active chats, leads, messages)
  - Conversation viewer with full transcript
  - Human agent reply capability
  - System prompt editor (create, edit, activate prompts)
  - Settings management (multilingual toggle, confidence threshold, etc.)
  - Lead management with CSV export
- **Concurrent handling** — processes 20+ simultaneous DM threads
- **SQLite** for zero-config local persistence

## Quick Start

### 1. Prerequisites

- **Node.js 18+**
- **Instagram Business Account** connected to a Facebook Page
- **Meta Developer App** with Instagram Messaging product enabled
- **DeepSeek API key** (already configured)

### 2. Install

```bash
cd ai-instagram
npm install
```

### 3. Configure

Edit `.env` with your credentials:

```env
# Required: Meta / Instagram
META_VERIFY_TOKEN=my-custom-verify-token       # You choose this
META_PAGE_ACCESS_TOKEN=your-page-access-token   # From Meta Developer Portal
META_APP_SECRET=your-meta-app-secret            # From Meta Developer Portal
INSTAGRAM_ACCOUNT_ID=your-instagram-account-id

# Already set: DeepSeek
DEEPSEEK_API_KEY=sk-958733c563f74320ac47daeaf328f5b0

# Optional: Google Sheets
GOOGLE_SHEET_ID=your-sheet-id
# Place service-account JSON at: config/google-credentials.json

# Admin login
ADMIN_USERNAME=admin
ADMIN_PASSWORD=change-me-now
```

### 4. Start

```bash
npm start
# or for development with auto-reload:
npm run dev
```

Server starts at `http://localhost:3000`:
- **Dashboard**: http://localhost:3000/dashboard
- **Webhook**: http://localhost:3000/webhook
- **Health**: http://localhost:3000/health

### 5. Run Tests

```bash
npm test
```

## Meta / Instagram Setup

### Step 1: Create Meta App

1. Go to https://developers.facebook.com/apps
2. Create a new app → Select "Business" type
3. Add the **Instagram** product
4. Under Instagram → Messaging, configure webhooks

### Step 2: Configure Webhook

Set the webhook URL to your **public** server URL:

```
Callback URL:      https://your-domain.com/webhook
Verify Token:      my-custom-verify-token  (must match META_VERIFY_TOKEN in .env)
Subscriptions:     ✅ messages
```

### Step 3: Generate Access Token

1. Go to your app → Instagram → API Setup
2. Add your Instagram Business account
3. Generate a Page Access Token with `instagram_manage_messages` permission
4. Copy this token to `META_PAGE_ACCESS_TOKEN` in `.env`

### Step 4: Go Live

1. Complete App Review for `instagram_manage_messages` permission
2. Switch app mode from Development to Live

## Exposing Locally (Development)

For local development, use ngrok to create a public URL:

```bash
# Install ngrok: https://ngrok.com/download
ngrok http 3000
```

Use the generated `https://xxxx.ngrok.io/webhook` URL in Meta's webhook config.

## Google Sheets Setup

1. Go to https://console.cloud.google.com
2. Create a service account with Google Sheets API enabled
3. Download the credentials JSON → place at `config/google-credentials.json`
4. Create a new Google Sheet
5. Share the sheet with the service account email (Editor access)
6. Copy the Sheet ID from the URL → set `GOOGLE_SHEET_ID` in `.env`

The bot will automatically:
- Create headers in a "Leads" sheet tab
- Append new leads as rows
- Sync unexported leads every 5 minutes

## Admin Dashboard

Access at http://localhost:3000/dashboard (login with `ADMIN_USERNAME`/`ADMIN_PASSWORD`).

### Tabs

| Tab | Description |
|-----|-------------|
| **Overview** | Live stats: active chats, messages today, leads, live threads |
| **Conversations** | Browse all DM threads, view transcripts, reply as human agent |
| **Leads** | View/search/export captured leads, sync to Google Sheets |
| **Prompts** | Create, edit, activate system prompts that control AI personality |
| **Settings** | Brand name, multilingual toggle, confidence threshold, etc. |

### Human Handoff

When the AI's confidence is below the threshold (default: 0.4), or it explicitly flags uncertainty:
1. The conversation is marked as "handed off"
2. The visitor receives a polite message that a human will follow up
3. In the dashboard, agents see the conversation with a yellow badge
4. Agents can reply directly (sent via Instagram API)
5. Click "Resume AI" to return the conversation to bot control

## Project Structure

```
ai-instagram/
├── config/
│   ├── index.js              # Centralised config loader
│   └── google-credentials.json  # (you provide)
├── src/
│   ├── server.js             # Express entry point
│   ├── database/
│   │   ├── setup.js          # SQLite schema & seed data
│   │   └── db.js             # Singleton DB connection
│   ├── services/
│   │   ├── instagram.js      # Meta Graph API client
│   │   ├── deepseek.js       # DeepSeek AI completions
│   │   ├── conversation.js   # Conversation persistence
│   │   ├── leads.js          # Lead storage & export
│   │   ├── googleSheets.js   # Sheets integration
│   │   └── chatbot.js        # Core orchestrator
│   ├── routes/
│   │   ├── webhook.js        # Instagram webhook endpoints
│   │   └── admin.js          # Admin API routes
│   ├── public/
│   │   ├── index.html        # Dashboard SPA
│   │   ├── style.css         # Dark theme styles
│   │   └── app.js            # Dashboard logic
│   └── utils/
│       └── logger.js         # Winston logger
├── tests/
│   └── test-bot.js           # Integration tests
├── data/                     # (auto-created) SQLite DB + logs
├── .env                      # Environment config
├── .env.example              # Template
├── .gitignore
├── package.json
└── README.md
```

## System Prompt Customisation

The default prompt teaches the AI to:
1. Greet warmly and answer questions
2. Keep responses concise (2-4 sentences — it's DM, not email)
3. Naturally guide toward need discovery
4. Collect lead info after rapport (name, email, phone, interest)
5. Output `LEAD_DATA: {...}` when info is collected
6. Match the visitor's language
7. Flag uncertainty with `HANDOFF_NEEDED:`

You can create and activate new prompts via the Dashboard → Prompts tab.

## Deployment (Production)

### Option A: VPS (Recommended)

```bash
# On your Ubuntu/Debian server:
sudo apt update && sudo apt install -y nodejs npm

# Clone and install
git clone <your-repo> /var/www/ai-instagram
cd /var/www/ai-instagram
npm ci --production

# Create systemd service
sudo tee /etc/systemd/system/ig-chatbot.service <<EOF
[Unit]
Description=AI Instagram Chatbot
After=network.target

[Service]
WorkingDirectory=/var/www/ai-instagram
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl enable ig-chatbot
sudo systemctl start ig-chatbot
```

### Option B: Docker

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --production
COPY . .
EXPOSE 3000
CMD ["node", "src/server.js"]
```

### Reverse Proxy (Nginx)

```nginx
server {
    listen 443 ssl;
    server_name your-domain.com;

    ssl_certificate     /etc/ssl/your-cert.pem;
    ssl_certificate_key /etc/ssl/your-key.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## API Reference

All admin endpoints require Basic Auth (`Authorization: Basic base64(user:pass)`).

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/webhook` | Meta webhook verification |
| POST | `/webhook` | Incoming DM events |
| GET | `/health` | Server health check |
| GET | `/api/admin/stats` | Dashboard statistics |
| GET | `/api/admin/conversations` | List conversations (paginated) |
| GET | `/api/admin/conversations/:id` | Full conversation + messages |
| POST | `/api/admin/conversations/:id/reply` | Send human agent reply |
| POST | `/api/admin/conversations/:id/handoff` | Hand off to human |
| POST | `/api/admin/conversations/:id/resume` | Resume AI handling |
| POST | `/api/admin/conversations/:id/close` | Close conversation |
| GET | `/api/admin/leads` | List leads (paginated) |
| GET | `/api/admin/leads/export/csv` | Export all leads as CSV |
| POST | `/api/admin/leads/sync-sheets` | Sync leads to Google Sheets |
| GET | `/api/admin/prompts` | List system prompts |
| POST | `/api/admin/prompts` | Create new prompt |
| PUT | `/api/admin/prompts/:id` | Update prompt |
| POST | `/api/admin/prompts/:id/activate` | Set as active prompt |
| GET | `/api/admin/settings` | Get all settings |
| PUT | `/api/admin/settings` | Update settings |

## License

Private — All rights reserved.
