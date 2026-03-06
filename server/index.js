// BrowseBot Server - Main Entry Point
import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import { initTelegramBot } from './telegram/bot.js';
import { initWebSocketServer } from './websocket/handler.js';
import { loadData, saveData } from './data/store.js';

const PORT = process.env.PORT || 3847;
const WS_PORT = process.env.WS_PORT || 3848;

// Initialize Express app
const app = express();
app.use(express.json());

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Start HTTP server
const httpServer = createServer(app);

httpServer.listen(PORT, '127.0.0.1', () => {
  console.log(`🤖 BrowseBot server running on http://127.0.0.1:${PORT}`);
});

// Initialize WebSocket server
const wsServer = initWebSocketServer(WS_PORT);
console.log(`🔌 WebSocket server running on ws://127.0.0.1:${WS_PORT}`);

// Initialize Telegram bot
if (process.env.TELEGRAM_BOT_TOKEN) {
  initTelegramBot();
  console.log('📱 Telegram bot initialized');
} else {
  console.warn('⚠️  TELEGRAM_BOT_TOKEN not set. Telegram bot will not start.');
  console.warn('   Create a .env file with your token. See .env.example');
}

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\nShutting down...');
  await saveData();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\nShutting down...');
  await saveData();
  process.exit(0);
});

// Log startup info
console.log('\n📋 Quick Start Guide:');
console.log('1. Create a Telegram bot via @BotFather');
console.log('2. Copy your bot token to .env file');
console.log('3. Load the extension in Chrome (chrome://extensions)');
console.log('4. Send /start to your Telegram bot');
console.log('5. Enter the pairing code in the extension\n');
