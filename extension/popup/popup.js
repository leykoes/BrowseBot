// BrowseBot Extension Popup

// State
let state = {
  connected: false,
  paired: false,
  deviceId: null,
  deviceName: 'This Device',
  currentUrl: null,
  currentTitle: null,
  workflows: [],
  chatHistory: [],
  pendingWorkflow: null
};

// DOM Elements
const elements = {
  connectionStatus: document.getElementById('connection-status'),
  statusText: document.querySelector('.status-text'),

  // Views
  viewOnboarding: document.getElementById('view-onboarding'),
  viewMain: document.getElementById('view-main'),
  viewWorkflowCreate: document.getElementById('view-workflow-create'),
  viewWorkflows: document.getElementById('view-workflows'),

  // Onboarding
  pairingCode: document.getElementById('pairing-code'),
  btnPair: document.getElementById('btn-pair'),
  pairingError: document.getElementById('pairing-error'),

  // Main
  deviceName: document.getElementById('device-name'),
  btnRename: document.getElementById('btn-rename'),
  currentUrl: document.getElementById('current-url'),
  btnAddWorkflow: document.getElementById('btn-add-workflow'),
  btnViewWorkflows: document.getElementById('btn-view-workflows'),
  pageWarning: document.getElementById('page-warning'),

  // Workflow Create
  btnBack: document.getElementById('btn-back'),
  workflowUrl: document.getElementById('workflow-url'),
  chatMessages: document.getElementById('chat-messages'),
  chatInput: document.getElementById('chat-input'),
  btnSend: document.getElementById('btn-send'),
  workflowPreview: document.getElementById('workflow-preview'),
  workflowSteps: document.getElementById('workflow-steps'),
  btnSaveWorkflow: document.getElementById('btn-save-workflow'),
  btnEditWorkflow: document.getElementById('btn-edit-workflow'),

  // Workflows List
  btnBackList: document.getElementById('btn-back-list'),
  workflowsList: document.getElementById('workflows-list'),

  // Footer
  btnSettings: document.getElementById('btn-settings'),
  btnHelp: document.getElementById('btn-help')
};

// WebSocket connection to local server
let ws = null;
const WS_URL = 'ws://127.0.0.1:3848';

// Initialize
async function init() {
  // Load saved state
  const saved = await chrome.storage.local.get(['deviceId', 'deviceName', 'paired']);
  if (saved.deviceId) {
    state.deviceId = saved.deviceId;
    state.deviceName = saved.deviceName || 'This Device';
    state.paired = saved.paired || false;
  }

  // Connect to WebSocket
  connectWebSocket();

  // Get current tab info
  await updateCurrentTab();

  // Setup event listeners
  setupEventListeners();

  // Load workflows
  await loadWorkflows();

  // Update UI
  updateUI();
}

// WebSocket Connection
function connectWebSocket() {
  if (ws && ws.readyState === WebSocket.OPEN) return;

  ws = new WebSocket(WS_URL);

  ws.onopen = () => {
    console.log('WebSocket connected');
    state.connected = true;
    updateConnectionStatus();

    // Register device if paired
    if (state.paired && state.deviceId) {
      ws.send(JSON.stringify({
        type: 'register',
        deviceId: state.deviceId
      }));
    }
  };

  ws.onmessage = (event) => {
    handleMessage(JSON.parse(event.data));
  };

  ws.onclose = () => {
    console.log('WebSocket disconnected');
    state.connected = false;
    updateConnectionStatus();

    // Reconnect after delay
    setTimeout(connectWebSocket, 3000);
  };

  ws.onerror = (error) => {
    console.error('WebSocket error:', error);
  };
}

// Handle incoming messages
function handleMessage(message) {
  console.log('Received message:', message);

  switch (message.type) {
    case 'pairing_success':
      state.paired = true;
      state.deviceId = message.deviceId;
      chrome.storage.local.set({
        deviceId: state.deviceId,
        deviceName: state.deviceName,
        paired: true
      });
      updateUI();
      break;

    case 'pairing_error':
      showPairingError(message.error);
      break;

    case 'ai_response':
      addChatMessage('assistant', message.content);
      if (message.workflow) {
        state.pendingWorkflow = message.workflow;
        showWorkflowPreview(message.workflow);
      }
      break;

    case 'execute_workflow':
      executeWorkflow(message.workflowId, message.params);
      break;

    case 'workflows_updated':
      loadWorkflows();
      break;
  }
}

// Update current tab info
async function updateCurrentTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      state.currentUrl = tab.url;
      state.currentTitle = tab.title;
      elements.currentUrl.textContent = truncateUrl(tab.url);

      // Check if valid page for workflow creation
      const isValidPage = tab.url &&
        !tab.url.startsWith('chrome://') &&
        !tab.url.startsWith('chrome-extension://') &&
        !tab.url.startsWith('about:') &&
        tab.url !== 'chrome://newtab/';

      elements.btnAddWorkflow.disabled = !isValidPage;
      elements.pageWarning.classList.toggle('hidden', isValidPage);
    }
  } catch (error) {
    console.error('Error getting current tab:', error);
  }
}

// Setup event listeners
function setupEventListeners() {
  // Pairing
  elements.btnPair.addEventListener('click', handlePairing);
  elements.pairingCode.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') handlePairing();
  });

  // Main view
  elements.btnRename.addEventListener('click', handleRenameDevice);
  elements.btnAddWorkflow.addEventListener('click', showWorkflowCreate);
  elements.btnViewWorkflows.addEventListener('click', showWorkflowsList);

  // Workflow create
  elements.btnBack.addEventListener('click', () => showView('main'));
  elements.btnSend.addEventListener('click', handleSendMessage);
  elements.chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  });
  elements.btnSaveWorkflow.addEventListener('click', saveWorkflow);
  elements.btnEditWorkflow.addEventListener('click', () => {
    elements.workflowPreview.classList.add('hidden');
    elements.chatInput.focus();
  });

  // Workflows list
  elements.btnBackList.addEventListener('click', () => showView('main'));

  // Footer
  elements.btnHelp.addEventListener('click', showHelp);
}

// Pairing
async function handlePairing() {
  const code = elements.pairingCode.value.trim();
  if (code.length !== 6) {
    showPairingError('Please enter a 6-digit code');
    return;
  }

  elements.btnPair.disabled = true;
  elements.btnPair.textContent = 'Connecting...';

  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'pair',
      code: code
    }));
  } else {
    showPairingError('Not connected to server. Make sure the server is running.');
    elements.btnPair.disabled = false;
    elements.btnPair.textContent = 'Connect';
  }
}

function showPairingError(message) {
  elements.pairingError.textContent = message;
  elements.pairingError.classList.remove('hidden');
  elements.btnPair.disabled = false;
  elements.btnPair.textContent = 'Connect';
}

// Device rename
async function handleRenameDevice() {
  const newName = prompt('Enter device name:', state.deviceName);
  if (newName && newName.trim()) {
    state.deviceName = newName.trim();
    elements.deviceName.textContent = state.deviceName;
    await chrome.storage.local.set({ deviceName: state.deviceName });

    // Notify server
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'update_device',
        deviceId: state.deviceId,
        name: state.deviceName
      }));
    }
  }
}

// Workflow Creation
function showWorkflowCreate() {
  elements.workflowUrl.textContent = truncateUrl(state.currentUrl);
  elements.chatMessages.innerHTML = `
    <div class="message assistant">
      <p>Hi! I'll help you create a workflow for this page.</p>
      <p>What would you like to automate? For example:</p>
      <ul>
        <li>"Generate an image with a prompt I provide"</li>
        <li>"Extract all headlines from this news page"</li>
        <li>"Fill out a form with data I specify"</li>
      </ul>
    </div>
  `;
  state.chatHistory = [];
  state.pendingWorkflow = null;
  elements.workflowPreview.classList.add('hidden');
  showView('workflow-create');
}

function handleSendMessage() {
  const message = elements.chatInput.value.trim();
  if (!message) return;

  // Add user message
  addChatMessage('user', message);
  elements.chatInput.value = '';

  // Show typing indicator
  showTypingIndicator();

  // Send to server for AI processing
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'create_workflow',
      message: message,
      url: state.currentUrl,
      title: state.currentTitle,
      chatHistory: state.chatHistory
    }));

    state.chatHistory.push({ role: 'user', content: message });
  } else {
    hideTypingIndicator();
    addChatMessage('assistant', 'Error: Not connected to server. Please make sure the server is running.');
  }
}

function addChatMessage(role, content) {
  hideTypingIndicator();

  const messageDiv = document.createElement('div');
  messageDiv.className = `message ${role}`;
  messageDiv.innerHTML = `<p>${escapeHtml(content)}</p>`;
  elements.chatMessages.appendChild(messageDiv);
  elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;

  if (role === 'assistant') {
    state.chatHistory.push({ role: 'assistant', content: content });
  }
}

function showTypingIndicator() {
  const indicator = document.createElement('div');
  indicator.className = 'message assistant typing-indicator';
  indicator.id = 'typing-indicator';
  indicator.innerHTML = '<span></span><span></span><span></span>';
  elements.chatMessages.appendChild(indicator);
  elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
}

function hideTypingIndicator() {
  const indicator = document.getElementById('typing-indicator');
  if (indicator) indicator.remove();
}

function showWorkflowPreview(workflow) {
  elements.workflowSteps.innerHTML = workflow.steps.map((step, i) => `
    <div class="workflow-step">
      <span class="step-icon">${getStepIcon(step.type)}</span>
      <span>${getStepDescription(step)}</span>
    </div>
  `).join('');

  elements.workflowPreview.classList.remove('hidden');
}

function getStepIcon(type) {
  const icons = {
    navigate: '🔗',
    click: '👆',
    input: '⌨️',
    waitForElement: '⏳',
    extract: '📋',
    scroll: '📜',
    screenshot: '📸'
  };
  return icons[type] || '▶️';
}

function getStepDescription(step) {
  switch (step.type) {
    case 'navigate': return `Go to ${step.url}`;
    case 'click': return `Click on element`;
    case 'input': return `Type "${step.value}"`;
    case 'waitForElement': return `Wait for element to appear`;
    case 'extract': return `Extract ${step.attribute || 'text'}`;
    case 'scroll': return `Scroll to element`;
    case 'screenshot': return `Take screenshot`;
    default: return step.type;
  }
}

async function saveWorkflow() {
  if (!state.pendingWorkflow) return;

  const name = prompt('Enter a name for this workflow:', state.pendingWorkflow.name || 'New Workflow');
  if (!name) return;

  state.pendingWorkflow.name = name;

  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'save_workflow',
      workflow: state.pendingWorkflow
    }));
  }

  showView('main');
  await loadWorkflows();
}

// Workflows List
function showWorkflowsList() {
  renderWorkflowsList();
  showView('workflows');
}

async function loadWorkflows() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'get_workflows'
    }));
  }
}

function renderWorkflowsList() {
  if (state.workflows.length === 0) {
    elements.workflowsList.innerHTML = '<p class="empty-state">No workflows yet. Create one to get started!</p>';
    return;
  }

  elements.workflowsList.innerHTML = state.workflows.map(wf => `
    <div class="workflow-item" data-id="${wf.id}">
      <div class="workflow-item-info">
        <h4>${escapeHtml(wf.name)}</h4>
        <p>${escapeHtml(wf.description || wf.urlPattern)}</p>
      </div>
      <div class="workflow-item-actions">
        <button class="btn-icon btn-run" title="Run now">▶️</button>
        <button class="btn-icon btn-delete" title="Delete">🗑️</button>
      </div>
    </div>
  `).join('');

  // Add event listeners
  elements.workflowsList.querySelectorAll('.btn-run').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const id = e.target.closest('.workflow-item').dataset.id;
      runWorkflow(id);
    });
  });

  elements.workflowsList.querySelectorAll('.btn-delete').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const id = e.target.closest('.workflow-item').dataset.id;
      deleteWorkflow(id);
    });
  });
}

function runWorkflow(id) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'run_workflow',
      workflowId: id
    }));
  }
}

async function deleteWorkflow(id) {
  if (!confirm('Are you sure you want to delete this workflow?')) return;

  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'delete_workflow',
      workflowId: id
    }));
  }
}

// Execute workflow (called from background)
async function executeWorkflow(workflowId, params) {
  // Send message to background script
  chrome.runtime.sendMessage({
    type: 'execute_workflow',
    workflowId: workflowId,
    params: params
  });
}

// UI Helpers
function showView(viewName) {
  elements.viewOnboarding.classList.add('hidden');
  elements.viewMain.classList.add('hidden');
  elements.viewWorkflowCreate.classList.add('hidden');
  elements.viewWorkflows.classList.add('hidden');

  switch (viewName) {
    case 'onboarding':
      elements.viewOnboarding.classList.remove('hidden');
      break;
    case 'main':
      elements.viewMain.classList.remove('hidden');
      updateCurrentTab();
      break;
    case 'workflow-create':
      elements.viewWorkflowCreate.classList.remove('hidden');
      elements.chatInput.focus();
      break;
    case 'workflows':
      elements.viewWorkflows.classList.remove('hidden');
      break;
  }
}

function updateUI() {
  if (state.paired) {
    elements.deviceName.textContent = state.deviceName;
    showView('main');
  } else {
    showView('onboarding');
  }
  updateConnectionStatus();
}

function updateConnectionStatus() {
  if (state.connected) {
    elements.connectionStatus.classList.add('connected');
    elements.connectionStatus.classList.remove('disconnected');
    elements.statusText.textContent = 'Connected';
  } else {
    elements.connectionStatus.classList.remove('connected');
    elements.connectionStatus.classList.add('disconnected');
    elements.statusText.textContent = 'Disconnected';
  }
}

function showHelp() {
  alert(`BrowseBot Help

1. Make sure the local server is running:
   cd server && npm start

2. Get a pairing code from Telegram:
   Send /start to your BrowseBot

3. Enter the code in this extension

4. Create workflows by describing what you want to automate

5. Run workflows from Telegram anytime!

For more help, visit the documentation.`);
}

// Utilities
function truncateUrl(url) {
  if (!url) return 'No page';
  if (url.length > 50) {
    return url.substring(0, 47) + '...';
  }
  return url;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', init);
