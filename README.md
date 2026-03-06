# BrowseBot (BB)

> Remotely control your browser via Telegram with AI-powered workflow automation.

You describe what you want to automate in natural language — BrowseBot's AI figures out the steps, saves them as a workflow, and executes them in your browser on demand from Telegram.

---

## Features

- **Telegram Remote Control** — Trigger browser actions from your phone, anywhere
- **AI Workflow Builder** — Describe a task in plain English; AI generates the automation steps
- **Parameter Support** — Reusable workflows that accept dynamic inputs at runtime (e.g. a prompt, a search term)
- **Multi-Device** — One Telegram account can control multiple machines
- **Multi-Model LLM** — Powered by [OpenRouter](https://openrouter.ai), so you can swap between Claude, GPT-4o, Gemini, Llama, etc. via a single env variable
- **Scheduled / Queued Execution** — Run once, run repeatedly, or queue multiple jobs

---

## Architecture

```
┌──────────────────────┐   WebSocket (localhost)   ┌──────────────────────┐   HTTPS   ┌─────────────────┐
│   Chrome Extension   │ ◄────────────────────────► │   Local Node Server  │ ◄────────► │  OpenRouter API │
│   (Manifest V3)      │                            │   (Express + WS)     │           │  (LLM of choice)│
└──────────┬───────────┘                            └──────────┬───────────┘           └─────────────────┘
           │ content script                                    │ long polling
           ▼                                                   ▼
  ┌─────────────────┐                              ┌──────────────────────┐
  │   Target Pages  │                              │    Telegram Bot API  │
  └─────────────────┘                              └──────────────────────┘
```

**Key design decisions:**
- The Node server binds to `127.0.0.1` only — no public exposure needed
- AI is used **only during workflow creation**; execution is deterministic JSON-driven
- Telegram serves as both the auth layer and the remote control interface

---

## Project Structure

```
BrowseBot/
├── extension/                   # Chrome Extension (Manifest V3)
│   ├── manifest.json
│   ├── popup/                   # Extension popup UI
│   │   ├── index.html
│   │   ├── popup.css
│   │   └── popup.js
│   ├── background/
│   │   └── service-worker.js    # Manages WebSocket connection & workflow dispatch
│   ├── content/
│   │   └── content.js           # Runs inside pages — executes workflow steps
│   └── icons/
│
└── server/                      # Local Node.js server
    ├── index.js                 # Entry point (Express + WebSocket + Telegram)
    ├── .env.example             # Environment variable template
    ├── telegram/
    │   └── bot.js               # Telegram bot commands & workflow triggering
    ├── websocket/
    │   └── handler.js           # WebSocket server (extension ↔ server messaging)
    ├── ai/
    │   ├── llm.js               # OpenRouter client (model-agnostic)
    │   └── prompts/
    │       └── workflow-prompts.js  # System prompt + generation prompts for AI
    ├── workflow/
    │   └── schema.js            # Workflow JSON validation & sanitization
    └── data/
        ├── store.js             # In-memory store with JSON persistence
        ├── devices.json         # Paired devices (auto-generated, git-ignored)
        └── workflows.json       # Saved workflows (auto-generated, git-ignored)
```

---

## Development Status

| Area | Status | Notes |
|---|---|---|
| Chrome Extension scaffold | ✅ Done | Manifest V3, popup UI, service worker |
| Extension ↔ Server WebSocket | ✅ Done | Reconnect + device registration |
| Device pairing (Telegram ↔ Extension) | ✅ Done | 6-digit code, 5-min expiry, single-use |
| Telegram bot commands | ✅ Done | `/start` `/pair` `/devices` `/workflows` `/run` |
| AI workflow builder (chat UI) | ✅ Done | Multi-turn chat in popup, OpenRouter backend |
| Workflow JSON schema + validation | ✅ Done | Step types, parameter refs, selector sanitization |
| Content script workflow executor | ✅ Done | All step types implemented |
| Background service worker executor | ✅ Done | New-tab execution, result reporting |
| Workflow parameter prompting | ✅ Done | Telegram asks for params before running |
| Data persistence (JSON files) | ✅ Done | Auto-save on change |
| Onboarding UI | ⚠️ Partial | Step guide shown; no interactive tutorial yet |
| Scheduled / cron execution | 🔲 Planned | Queue & repeat runs |
| Workflow execution history / logs | 🔲 Planned | Per-run audit trail |
| Extension settings page | 🔲 Planned | Model selector, device rename |
| Real extension icons | 🔲 Planned | Placeholder PNGs currently in use |

---

## Setup

### Prerequisites

- [Node.js](https://nodejs.org) v18+
- Google Chrome
- A Telegram account
- An [OpenRouter](https://openrouter.ai) API key

### 1. Clone the repo

```bash
git clone https://github.com/leykoes/BrowseBot.git
cd BrowseBot
```

### 2. Create a Telegram bot

1. Open Telegram → search `@BotFather`
2. Send `/newbot`, follow the prompts
3. Copy the bot token

### 3. Configure the server

```bash
cd server
cp .env.example .env
```

Edit `.env`:

```env
TELEGRAM_BOT_TOKEN=your_telegram_bot_token
OPENROUTER_API_KEY=your_openrouter_api_key

# Any model available on openrouter.ai:
LLM_MODEL=anthropic/claude-sonnet-4
```

**Supported models (examples):**

| Model ID | Provider |
|---|---|
| `anthropic/claude-sonnet-4` | Anthropic |
| `openai/gpt-4o` | OpenAI |
| `google/gemini-2.0-flash-exp` | Google |
| `meta-llama/llama-3.3-70b-instruct` | Meta |
| `deepseek/deepseek-chat` | DeepSeek |

### 4. Start the server

```bash
npm install
npm start        # production
npm run dev      # auto-reload on file changes
```

You should see:
```
🔌 WebSocket server running on ws://127.0.0.1:3848
📱 Telegram bot initialized
🤖 BrowseBot server running on http://127.0.0.1:3847
```

### 5. Load the Chrome extension

1. Go to `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select the `extension/` folder

### 6. Pair your device

1. Send `/start` to your Telegram bot → you'll receive a 6-digit code
2. Click the BrowseBot icon in Chrome
3. Enter the code → "Connected" status appears

---

## Usage

### Creating a workflow

1. Navigate to the target page in Chrome
2. Open the BrowseBot extension popup
3. Click **"Add Workflow for This Page"**
4. Chat with the AI — describe what you want to automate
5. Review the generated steps, then click **Save Workflow**

The workflow is saved locally and immediately available in your Telegram bot.

**Example prompts:**
- *"Generate an image — I'll provide the prompt each time"*
- *"Extract all headline titles from this news page"*
- *"Search for a product and return the first price"*

### Running a workflow from Telegram

```
/workflows          → shows your saved workflows as buttons
/run <name>         → run a workflow by name
```

If the workflow has parameters, the bot will ask for them before executing.

---

## Workflow JSON Schema

Workflows are stored as JSON. You can inspect or hand-edit them in `server/data/workflows.json`.

```json
{
  "id": "uuid",
  "name": "Search Google",
  "description": "Search Google and return the first result title",
  "url": "https://google.com",
  "urlPattern": "google.com/*",
  "parameters": [
    {
      "id": "query",
      "name": "Search Query",
      "type": "text",
      "required": true
    }
  ],
  "steps": [
    { "type": "navigate", "url": "https://google.com" },
    { "type": "waitForElement", "selector": "input[name='q']" },
    { "type": "input", "selector": "input[name='q']", "value": "{{query}}" },
    { "type": "click", "selector": "input[type='submit']" },
    { "type": "waitForElement", "selector": "#search", "timeout": 10000 },
    { "type": "extract", "selector": "h3", "outputKey": "firstResult" }
  ],
  "outputs": ["firstResult"]
}
```

### Step reference

| Type | Description | Key fields |
|---|---|---|
| `navigate` | Go to a URL | `url` |
| `click` | Click an element | `selector` |
| `input` | Type into a field | `selector`, `value` |
| `waitForElement` | Wait for element to appear | `selector`, `timeout` (ms) |
| `extract` | Get text or attribute | `selector`, `outputKey`, `attribute?` |
| `extractAll` | Get from all matching elements | `selector`, `outputKey` |
| `scroll` | Scroll to element or position | `selector` or `y` |
| `wait` | Pause | `duration` (ms) |
| `conditional` | Branch on element presence | `selector`, `ifTrue[]`, `ifFalse[]` |

Use `{{paramId}}` in `value` or `url` fields to reference workflow parameters.

---

## Security Notes

- The WebSocket server binds to `127.0.0.1` only — not reachable from outside your machine
- Pairing codes are 6-digit, single-use, and expire after 5 minutes
- API tokens are stored in `.env` which is git-ignored
- Workflow selectors are sanitized to prevent injection
- No credentials are ever stored in workflow definitions

---

## Troubleshooting

**Extension shows "Disconnected"**
→ Make sure the server is running. Check that ports 3847/3848 are free:
```bash
lsof -i :3847
lsof -i :3848
```

**Telegram bot not responding**
→ Verify `TELEGRAM_BOT_TOKEN` in `.env` is correct and the server is running.

**Workflow execution fails**
→ Open Chrome DevTools → Console on the target page to see content script errors.
→ Selectors may have changed; recreate the workflow on the updated page.

**AI returns no workflow JSON**
→ Try rephrasing your request to be more specific.
→ Check `OPENROUTER_API_KEY` is valid and the selected `LLM_MODEL` is available.

---

## Contributing

This is currently a personal prototype. Contributions welcome — please open an issue first to discuss changes.

## License

MIT
