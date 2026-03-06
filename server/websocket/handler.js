// WebSocket handler for extension communication
import { WebSocketServer, WebSocket } from 'ws';
import { v4 as uuidv4 } from 'uuid';
import {
  store,
  validatePairingCode,
  addDevice,
  updateDevice,
  getDeviceById,
  saveWorkflow,
  deleteWorkflow,
  getWorkflowById,
  getWorkflowsForUser
} from '../data/store.js';
import { processAIRequest } from '../ai/llm.js';
import { sendToTelegram } from '../telegram/bot.js';

let wss = null;

export function initWebSocketServer(port) {
  wss = new WebSocketServer({
    port: port,
    host: '127.0.0.1' // Bind to localhost only for security
  });

  wss.on('connection', (ws) => {
    console.log('New WebSocket connection');
    let deviceId = null;

    ws.on('message', async (data) => {
      try {
        const message = JSON.parse(data.toString());
        await handleMessage(ws, message, (id) => { deviceId = id; });
      } catch (error) {
        console.error('WebSocket message error:', error);
        ws.send(JSON.stringify({
          type: 'error',
          error: error.message
        }));
      }
    });

    ws.on('close', () => {
      console.log('WebSocket connection closed');
      if (deviceId && store.deviceConnections[deviceId]) {
        delete store.deviceConnections[deviceId];
      }
    });

    ws.on('error', (error) => {
      console.error('WebSocket error:', error);
    });

    // Send welcome message
    ws.send(JSON.stringify({
      type: 'connected',
      timestamp: new Date().toISOString()
    }));
  });

  return wss;
}

async function handleMessage(ws, message, setDeviceId) {
  console.log('Received message:', message.type);

  switch (message.type) {
    case 'pair':
      await handlePairing(ws, message.code);
      break;

    case 'register':
      handleRegister(ws, message.deviceId, message.isBackground);
      setDeviceId(message.deviceId);
      break;

    case 'update_device':
      handleUpdateDevice(message.deviceId, message.name);
      break;

    case 'create_workflow':
      await handleCreateWorkflow(ws, message);
      break;

    case 'save_workflow':
      handleSaveWorkflow(ws, message.workflow);
      break;

    case 'delete_workflow':
      handleDeleteWorkflow(ws, message.workflowId);
      break;

    case 'get_workflows':
      handleGetWorkflows(ws);
      break;

    case 'run_workflow':
      await handleRunWorkflow(message.workflowId, message.params);
      break;

    case 'workflow_result':
      handleWorkflowResult(message);
      break;

    case 'pong':
      // Keep-alive response
      break;

    default:
      console.log('Unknown message type:', message.type);
  }
}

async function handlePairing(ws, code) {
  const telegramUserId = validatePairingCode(code);

  if (!telegramUserId) {
    ws.send(JSON.stringify({
      type: 'pairing_error',
      error: 'Invalid or expired pairing code'
    }));
    return;
  }

  // Create new device
  const deviceId = uuidv4();
  const device = {
    id: deviceId,
    name: 'Browser Device',
    pairedAt: new Date().toISOString(),
    lastSeen: new Date().toISOString()
  };

  // Save device
  addDevice(telegramUserId, device);

  // Store connection
  store.deviceConnections[deviceId] = ws;

  // Send success to extension
  ws.send(JSON.stringify({
    type: 'pairing_success',
    deviceId: deviceId,
    deviceName: device.name
  }));

  // Notify user on Telegram
  sendToTelegram(telegramUserId, `✅ Device paired successfully!\n\nDevice ID: ${deviceId.substring(0, 8)}...\n\nYou can now create workflows in the browser extension and run them from Telegram.`);
}

function handleRegister(ws, deviceId, isBackground) {
  const result = getDeviceById(deviceId);
  if (result) {
    store.deviceConnections[deviceId] = ws;
    updateDevice(deviceId, { lastSeen: new Date().toISOString() });
    console.log(`Device registered: ${deviceId} (background: ${isBackground})`);
  }
}

function handleUpdateDevice(deviceId, name) {
  updateDevice(deviceId, { name });
}

async function handleCreateWorkflow(ws, message) {
  try {
    const response = await processAIRequest({
      type: 'create_workflow',
      message: message.message,
      url: message.url,
      title: message.title,
      chatHistory: message.chatHistory
    });

    ws.send(JSON.stringify({
      type: 'ai_response',
      content: response.message,
      workflow: response.workflow
    }));
  } catch (error) {
    console.error('AI processing error:', error);
    ws.send(JSON.stringify({
      type: 'ai_response',
      content: `Sorry, I encountered an error: ${error.message}. Please try again.`
    }));
  }
}

function handleSaveWorkflow(ws, workflow) {
  // Find user ID from device connection
  let userId = null;
  for (const [deviceId, connection] of Object.entries(store.deviceConnections)) {
    if (connection === ws) {
      const result = getDeviceById(deviceId);
      if (result) {
        userId = result.userId;
        break;
      }
    }
  }

  if (!userId) {
    ws.send(JSON.stringify({
      type: 'error',
      error: 'Device not registered'
    }));
    return;
  }

  // Add metadata
  workflow.id = workflow.id || uuidv4();
  workflow.userId = userId;
  workflow.createdAt = new Date().toISOString();

  saveWorkflow(workflow);

  ws.send(JSON.stringify({
    type: 'workflow_saved',
    workflowId: workflow.id
  }));

  // Notify user on Telegram
  sendToTelegram(userId, `📋 New workflow created!\n\n*${workflow.name}*\n${workflow.description || ''}\n\nUse /workflows to see all your workflows.`);
}

function handleDeleteWorkflow(ws, workflowId) {
  deleteWorkflow(workflowId);
  ws.send(JSON.stringify({
    type: 'workflow_deleted',
    workflowId: workflowId
  }));
}

function handleGetWorkflows(ws) {
  // Find user ID from device connection
  for (const [deviceId, connection] of Object.entries(store.deviceConnections)) {
    if (connection === ws) {
      const result = getDeviceById(deviceId);
      if (result) {
        const workflows = getWorkflowsForUser(result.userId);
        ws.send(JSON.stringify({
          type: 'workflows_list',
          workflows: workflows
        }));
        return;
      }
    }
  }
}

async function handleRunWorkflow(workflowId, params) {
  const workflow = getWorkflowById(workflowId);
  if (!workflow) {
    console.error('Workflow not found:', workflowId);
    return;
  }

  // Find connected device for this user
  const devices = Object.entries(store.deviceConnections);
  for (const [deviceId, ws] of devices) {
    const result = getDeviceById(deviceId);
    if (result && result.userId === workflow.userId && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'execute_workflow',
        workflowId: workflowId,
        workflow: workflow,
        params: params
      }));

      sendToTelegram(workflow.userId, `🚀 Running workflow: *${workflow.name}*`);
      return;
    }
  }

  // No connected device
  sendToTelegram(workflow.userId, `⚠️ Cannot run workflow: No browser connected.\n\nMake sure your browser with BrowseBot extension is open and connected.`);
}

function handleWorkflowResult(message) {
  const workflow = getWorkflowById(message.workflowId);
  if (!workflow) return;

  if (message.success) {
    let resultText = `✅ Workflow completed: *${workflow.name}*`;
    if (message.outputs && Object.keys(message.outputs).length > 0) {
      resultText += '\n\n📊 Results:\n';
      for (const [key, value] of Object.entries(message.outputs)) {
        if (Array.isArray(value)) {
          resultText += `\n*${key}:*\n${value.slice(0, 10).map((v, i) => `${i + 1}. ${v}`).join('\n')}`;
          if (value.length > 10) {
            resultText += `\n... and ${value.length - 10} more`;
          }
        } else {
          resultText += `*${key}:* ${value}\n`;
        }
      }
    }
    sendToTelegram(workflow.userId, resultText);
  } else {
    sendToTelegram(workflow.userId, `❌ Workflow failed: *${workflow.name}*\n\nError: ${message.error}`);
  }
}

// Export for telegram bot to trigger workflow execution
export function triggerWorkflowExecution(workflowId, params) {
  handleRunWorkflow(workflowId, params);
}

// Check if user has connected devices
export function hasConnectedDevice(userId) {
  for (const [deviceId, ws] of Object.entries(store.deviceConnections)) {
    const result = getDeviceById(deviceId);
    if (result && result.userId === userId && ws.readyState === WebSocket.OPEN) {
      return true;
    }
  }
  return false;
}
