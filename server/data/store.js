// Data storage management
import { readFile, writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const DATA_DIR = __dirname;
const DEVICES_FILE = join(DATA_DIR, 'devices.json');
const WORKFLOWS_FILE = join(DATA_DIR, 'workflows.json');

// In-memory data store
export const store = {
  devices: {},      // { telegramUserId: { devices: [...] } }
  workflows: {},    // { workflowId: workflow }
  pairingCodes: {}, // { code: { telegramUserId, expiresAt } }
  deviceConnections: {} // { deviceId: wsConnection }
};

// Load data from files
export async function loadData() {
  try {
    // Ensure data directory exists
    if (!existsSync(DATA_DIR)) {
      await mkdir(DATA_DIR, { recursive: true });
    }

    // Load devices
    if (existsSync(DEVICES_FILE)) {
      const data = await readFile(DEVICES_FILE, 'utf-8');
      store.devices = JSON.parse(data);
      console.log(`📂 Loaded ${Object.keys(store.devices).length} user(s) from devices.json`);
    } else {
      await writeFile(DEVICES_FILE, '{}');
    }

    // Load workflows
    if (existsSync(WORKFLOWS_FILE)) {
      const data = await readFile(WORKFLOWS_FILE, 'utf-8');
      store.workflows = JSON.parse(data);
      console.log(`📂 Loaded ${Object.keys(store.workflows).length} workflow(s) from workflows.json`);
    } else {
      await writeFile(WORKFLOWS_FILE, '{}');
    }
  } catch (error) {
    console.error('Error loading data:', error);
  }
}

// Save data to files
export async function saveData() {
  try {
    await writeFile(DEVICES_FILE, JSON.stringify(store.devices, null, 2));
    await writeFile(WORKFLOWS_FILE, JSON.stringify(store.workflows, null, 2));
  } catch (error) {
    console.error('Error saving data:', error);
  }
}

// Device management
export function getDevicesForUser(telegramUserId) {
  return store.devices[telegramUserId]?.devices || [];
}

export function addDevice(telegramUserId, device) {
  if (!store.devices[telegramUserId]) {
    store.devices[telegramUserId] = { devices: [] };
  }
  store.devices[telegramUserId].devices.push(device);
  saveData();
}

export function updateDevice(deviceId, updates) {
  for (const userId in store.devices) {
    const devices = store.devices[userId].devices;
    const device = devices.find(d => d.id === deviceId);
    if (device) {
      Object.assign(device, updates);
      saveData();
      return device;
    }
  }
  return null;
}

export function getDeviceById(deviceId) {
  for (const userId in store.devices) {
    const device = store.devices[userId].devices.find(d => d.id === deviceId);
    if (device) {
      return { device, userId };
    }
  }
  return null;
}

// Pairing code management
export function generatePairingCode(telegramUserId) {
  // Generate 6-digit code
  const code = Math.floor(100000 + Math.random() * 900000).toString();

  // Expire in 5 minutes
  store.pairingCodes[code] = {
    telegramUserId,
    expiresAt: Date.now() + 5 * 60 * 1000
  };

  // Cleanup expired codes
  cleanupExpiredCodes();

  return code;
}

export function validatePairingCode(code) {
  const pairing = store.pairingCodes[code];
  if (!pairing) return null;
  if (Date.now() > pairing.expiresAt) {
    delete store.pairingCodes[code];
    return null;
  }

  // Code is single-use
  const telegramUserId = pairing.telegramUserId;
  delete store.pairingCodes[code];

  return telegramUserId;
}

function cleanupExpiredCodes() {
  const now = Date.now();
  for (const code in store.pairingCodes) {
    if (now > store.pairingCodes[code].expiresAt) {
      delete store.pairingCodes[code];
    }
  }
}

// Workflow management
export function getWorkflowsForUser(telegramUserId) {
  const workflows = [];
  for (const id in store.workflows) {
    if (store.workflows[id].userId === telegramUserId) {
      workflows.push(store.workflows[id]);
    }
  }
  return workflows;
}

export function getWorkflowById(workflowId) {
  return store.workflows[workflowId];
}

export function saveWorkflow(workflow) {
  store.workflows[workflow.id] = workflow;
  saveData();
}

export function deleteWorkflow(workflowId) {
  delete store.workflows[workflowId];
  saveData();
}

// Initialize data on module load
loadData();
