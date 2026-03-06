// Telegram Bot Handler
import TelegramBot from 'node-telegram-bot-api';
import {
  store,
  generatePairingCode,
  getDevicesForUser,
  getWorkflowsForUser,
  getWorkflowById
} from '../data/store.js';
import { triggerWorkflowExecution, hasConnectedDevice } from '../websocket/handler.js';

let bot = null;

export function initTelegramBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.error('TELEGRAM_BOT_TOKEN is not set');
    return;
  }

  bot = new TelegramBot(token, { polling: true });

  // Command handlers
  bot.onText(/\/start/, handleStart);
  bot.onText(/\/help/, handleHelp);
  bot.onText(/\/devices/, handleDevices);
  bot.onText(/\/workflows/, handleWorkflows);
  bot.onText(/\/run(?:\s+(.+))?/, handleRun);
  bot.onText(/\/pair/, handlePair);

  // Callback query handler for inline buttons
  bot.on('callback_query', handleCallbackQuery);

  // Error handler
  bot.on('polling_error', (error) => {
    console.error('Telegram polling error:', error.code);
  });

  console.log('Telegram bot started with polling');
}

// Send message to user
export function sendToTelegram(userId, message, options = {}) {
  if (!bot) return;
  bot.sendMessage(userId, message, {
    parse_mode: 'Markdown',
    ...options
  });
}

// Command: /start
async function handleStart(msg) {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();

  const devices = getDevicesForUser(userId);

  if (devices.length === 0) {
    // New user - generate pairing code
    const code = generatePairingCode(userId);

    await bot.sendMessage(chatId, `
🤖 *Welcome to BrowseBot!*

I'll help you control your browser remotely.

*Step 1:* Install the BrowseBot Chrome extension

*Step 2:* Start the local server:
\`cd server && npm start\`

*Step 3:* Enter this pairing code in the extension:

🔑 *${code}*

_This code expires in 5 minutes._

Once paired, you can create workflows in your browser and run them from here!
`, { parse_mode: 'Markdown' });
  } else {
    // Existing user
    await bot.sendMessage(chatId, `
🤖 *Welcome back to BrowseBot!*

You have *${devices.length}* paired device(s).

📋 /workflows - View your workflows
📱 /devices - Manage devices
➕ /pair - Pair a new device
❓ /help - Get help
`, { parse_mode: 'Markdown' });
  }
}

// Command: /help
async function handleHelp(msg) {
  const chatId = msg.chat.id;

  await bot.sendMessage(chatId, `
🤖 *BrowseBot Help*

*Commands:*
/start - Get started or see status
/pair - Get a new pairing code
/devices - List your paired devices
/workflows - View and run workflows
/run <name> - Run a workflow by name

*How it works:*
1. Pair your browser with the extension
2. Create workflows by describing what you want to automate
3. Run workflows anytime from Telegram

*Tips:*
• Keep your browser open for workflows to run
• Create workflows for repetitive tasks
• Use parameters for flexible automation

Need more help? Check the documentation!
`, { parse_mode: 'Markdown' });
}

// Command: /pair
async function handlePair(msg) {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();

  const code = generatePairingCode(userId);

  await bot.sendMessage(chatId, `
🔗 *New Pairing Code*

Enter this code in the BrowseBot extension:

🔑 *${code}*

_This code expires in 5 minutes and can only be used once._
`, { parse_mode: 'Markdown' });
}

// Command: /devices
async function handleDevices(msg) {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();

  const devices = getDevicesForUser(userId);

  if (devices.length === 0) {
    await bot.sendMessage(chatId, `
📱 *No devices paired*

Use /pair to get a pairing code for your browser.
`, { parse_mode: 'Markdown' });
    return;
  }

  const deviceList = devices.map((d, i) => {
    const isOnline = hasConnectedDevice(userId) ? '🟢' : '🔴';
    return `${i + 1}. ${isOnline} *${d.name}*\n   Paired: ${new Date(d.pairedAt).toLocaleDateString()}`;
  }).join('\n\n');

  await bot.sendMessage(chatId, `
📱 *Your Devices*

${deviceList}

🟢 = Online  🔴 = Offline

Use /pair to add another device.
`, { parse_mode: 'Markdown' });
}

// Command: /workflows
async function handleWorkflows(msg) {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();

  const workflows = getWorkflowsForUser(userId);

  if (workflows.length === 0) {
    await bot.sendMessage(chatId, `
📋 *No workflows yet*

Create workflows in the BrowseBot browser extension by:
1. Navigate to a webpage
2. Click "Add Workflow"
3. Describe what you want to automate

Then you can run them from here!
`, { parse_mode: 'Markdown' });
    return;
  }

  const keyboard = workflows.map(wf => [{
    text: `▶️ ${wf.name}`,
    callback_data: `run:${wf.id}`
  }]);

  await bot.sendMessage(chatId, `
📋 *Your Workflows*

Tap a workflow to run it:
`, {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: keyboard
    }
  });
}

// Command: /run <workflow>
async function handleRun(msg, match) {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  const workflowName = match[1]?.trim();

  if (!workflowName) {
    await bot.sendMessage(chatId, `
Usage: /run <workflow name>

Or use /workflows to see a list of available workflows.
`, { parse_mode: 'Markdown' });
    return;
  }

  const workflows = getWorkflowsForUser(userId);
  const workflow = workflows.find(w =>
    w.name.toLowerCase() === workflowName.toLowerCase() ||
    w.name.toLowerCase().includes(workflowName.toLowerCase())
  );

  if (!workflow) {
    await bot.sendMessage(chatId, `
❌ Workflow not found: "${workflowName}"

Use /workflows to see available workflows.
`, { parse_mode: 'Markdown' });
    return;
  }

  await runWorkflow(chatId, userId, workflow);
}

// Handle callback queries (inline button presses)
async function handleCallbackQuery(query) {
  const chatId = query.message.chat.id;
  const userId = query.from.id.toString();
  const data = query.data;

  await bot.answerCallbackQuery(query.id);

  if (data.startsWith('run:')) {
    const workflowId = data.substring(4);
    const workflow = getWorkflowById(workflowId);

    if (!workflow) {
      await bot.sendMessage(chatId, '❌ Workflow not found.');
      return;
    }

    // Check if workflow has parameters
    if (workflow.parameters && workflow.parameters.length > 0) {
      // Store pending workflow execution
      store.pendingExecutions = store.pendingExecutions || {};
      store.pendingExecutions[userId] = {
        workflowId: workflowId,
        params: {},
        currentParam: 0
      };

      // Ask for first parameter
      const param = workflow.parameters[0];
      await bot.sendMessage(chatId, `
📝 *${workflow.name}*

Please enter: *${param.name}*
${param.description || ''}
`, { parse_mode: 'Markdown' });

      // Set up listener for parameter input
      setupParameterListener(userId);
    } else {
      await runWorkflow(chatId, userId, workflow);
    }
  } else if (data.startsWith('param:')) {
    // Handle parameter selection (if using buttons for params)
  }
}

// Setup listener for workflow parameters
function setupParameterListener(userId) {
  const listener = async (msg) => {
    if (msg.from.id.toString() !== userId) return;

    const pending = store.pendingExecutions?.[userId];
    if (!pending) {
      bot.removeListener('message', listener);
      return;
    }

    const workflow = getWorkflowById(pending.workflowId);
    if (!workflow) {
      delete store.pendingExecutions[userId];
      bot.removeListener('message', listener);
      return;
    }

    const currentParam = workflow.parameters[pending.currentParam];
    pending.params[currentParam.id] = msg.text;
    pending.currentParam++;

    if (pending.currentParam < workflow.parameters.length) {
      // Ask for next parameter
      const nextParam = workflow.parameters[pending.currentParam];
      await bot.sendMessage(msg.chat.id, `
Please enter: *${nextParam.name}*
${nextParam.description || ''}
`, { parse_mode: 'Markdown' });
    } else {
      // All parameters collected, run workflow
      bot.removeListener('message', listener);
      const params = pending.params;
      delete store.pendingExecutions[userId];

      await runWorkflow(msg.chat.id, userId, workflow, params);
    }
  };

  bot.on('message', listener);

  // Timeout after 5 minutes
  setTimeout(() => {
    if (store.pendingExecutions?.[userId]) {
      delete store.pendingExecutions[userId];
      bot.removeListener('message', listener);
    }
  }, 5 * 60 * 1000);
}

// Run a workflow
async function runWorkflow(chatId, userId, workflow, params = {}) {
  // Check if device is connected
  if (!hasConnectedDevice(userId)) {
    await bot.sendMessage(chatId, `
⚠️ *No browser connected*

Please make sure:
1. Your browser is open
2. The BrowseBot extension is active
3. The local server is running

Then try again.
`, { parse_mode: 'Markdown' });
    return;
  }

  await bot.sendMessage(chatId, `
🚀 *Starting workflow: ${workflow.name}*

Running in your browser...
`, { parse_mode: 'Markdown' });

  triggerWorkflowExecution(workflow.id, params);
}
