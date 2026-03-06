// BrowseBot Background Service Worker

const WS_URL = 'ws://127.0.0.1:3848';
let ws = null;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 10;

// Initialize
console.log('BrowseBot Service Worker initialized');

// Connect to WebSocket server
function connectWebSocket() {
  if (ws && ws.readyState === WebSocket.OPEN) return;

  try {
    ws = new WebSocket(WS_URL);

    ws.onopen = async () => {
      console.log('Background: WebSocket connected');
      reconnectAttempts = 0;

      // Register device if paired
      const { deviceId, paired } = await chrome.storage.local.get(['deviceId', 'paired']);
      if (paired && deviceId) {
        ws.send(JSON.stringify({
          type: 'register',
          deviceId: deviceId,
          isBackground: true
        }));
      }
    };

    ws.onmessage = (event) => {
      handleMessage(JSON.parse(event.data));
    };

    ws.onclose = () => {
      console.log('Background: WebSocket disconnected');
      scheduleReconnect();
    };

    ws.onerror = (error) => {
      console.error('Background: WebSocket error', error);
    };
  } catch (error) {
    console.error('Background: Failed to connect WebSocket', error);
    scheduleReconnect();
  }
}

function scheduleReconnect() {
  if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
    reconnectAttempts++;
    const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 30000);
    console.log(`Background: Reconnecting in ${delay}ms (attempt ${reconnectAttempts})`);
    setTimeout(connectWebSocket, delay);
  }
}

// Handle incoming messages from server
async function handleMessage(message) {
  console.log('Background received:', message.type);

  switch (message.type) {
    case 'execute_workflow':
      await executeWorkflow(message.workflowId, message.workflow, message.params);
      break;

    case 'get_page_info':
      await sendPageInfo(message.tabId);
      break;

    case 'ping':
      ws.send(JSON.stringify({ type: 'pong' }));
      break;
  }
}

// Execute a workflow
async function executeWorkflow(workflowId, workflow, params) {
  console.log('Executing workflow:', workflowId);

  try {
    // Create new tab for workflow execution
    const tab = await chrome.tabs.create({
      url: workflow.url || workflow.steps[0]?.url,
      active: false // Run in background
    });

    // Wait for tab to load
    await waitForTabLoad(tab.id);

    // Execute workflow steps
    const result = await chrome.tabs.sendMessage(tab.id, {
      type: 'execute_workflow',
      workflow: workflow,
      params: params
    });

    // Send result back to server
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'workflow_result',
        workflowId: workflowId,
        success: result.success,
        outputs: result.outputs,
        error: result.error
      }));
    }

    // Optionally close the tab after execution
    // await chrome.tabs.remove(tab.id);

  } catch (error) {
    console.error('Workflow execution error:', error);

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'workflow_result',
        workflowId: workflowId,
        success: false,
        error: error.message
      }));
    }
  }
}

// Wait for tab to fully load
function waitForTabLoad(tabId) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('Tab load timeout'));
    }, 30000);

    const listener = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(listener);
        // Give page a moment to initialize
        setTimeout(resolve, 1000);
      }
    };

    chrome.tabs.onUpdated.addListener(listener);
  });
}

// Send current page info to content script
async function sendPageInfo(tabId) {
  try {
    const result = await chrome.tabs.sendMessage(tabId, {
      type: 'get_page_info'
    });

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'page_info',
        tabId: tabId,
        info: result
      }));
    }
  } catch (error) {
    console.error('Error getting page info:', error);
  }
}

// Listen for messages from popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'execute_workflow') {
    executeWorkflow(message.workflowId, message.workflow, message.params)
      .then(result => sendResponse({ success: true, result }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true; // Keep channel open for async response
  }

  if (message.type === 'get_connection_status') {
    sendResponse({ connected: ws && ws.readyState === WebSocket.OPEN });
    return true;
  }
});

// Listen for tab updates to track current page
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.active) {
    // Could notify popup about page change
  }
});

// Start connection
connectWebSocket();

// Keep service worker alive with periodic alarm
chrome.alarms.create('keepAlive', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'keepAlive') {
    // Just keep the service worker active
    if (ws && ws.readyState !== WebSocket.OPEN) {
      connectWebSocket();
    }
  }
});
