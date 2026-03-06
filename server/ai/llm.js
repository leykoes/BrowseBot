// LLM Integration via OpenRouter (supports multiple providers)
import OpenAI from 'openai';
import { getSystemPrompt, getWorkflowGenerationPrompt } from './prompts/workflow-prompts.js';

let client = null;

function getClient() {
  if (!client) {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      throw new Error('OPENROUTER_API_KEY is not set');
    }
    client = new OpenAI({
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: apiKey,
      defaultHeaders: {
        'HTTP-Referer': 'http://localhost:3847',
        'X-Title': 'BrowseBot'
      }
    });
  }
  return client;
}

// Get current model from env or default
function getModel() {
  return process.env.LLM_MODEL || 'anthropic/claude-sonnet-4';
}

export async function processAIRequest(request) {
  const { type, message, url, title, chatHistory } = request;

  switch (type) {
    case 'create_workflow':
      return await generateWorkflow(message, url, title, chatHistory);
    default:
      throw new Error(`Unknown AI request type: ${type}`);
  }
}

async function generateWorkflow(userMessage, url, title, chatHistory = []) {
  const openai = getClient();
  const model = getModel();

  // Build messages array
  const messages = [
    { role: 'system', content: getSystemPrompt() }
  ];

  // Add chat history
  for (const msg of chatHistory) {
    messages.push({
      role: msg.role,
      content: msg.content
    });
  }

  // Add current user message with page context
  const userPrompt = getWorkflowGenerationPrompt(userMessage, url, title);
  messages.push({
    role: 'user',
    content: userPrompt
  });

  try {
    console.log(`🤖 Calling LLM: ${model}`);

    const response = await openai.chat.completions.create({
      model: model,
      max_tokens: 4096,
      messages: messages
    });

    // Parse the response
    const content = response.choices[0].message.content;

    // Try to extract workflow JSON if present
    const workflowMatch = content.match(/```json\n([\s\S]*?)\n```/);
    let workflow = null;

    if (workflowMatch) {
      try {
        workflow = JSON.parse(workflowMatch[1]);
        // Validate workflow structure
        if (!workflow.steps || !Array.isArray(workflow.steps)) {
          workflow = null;
        }
      } catch (e) {
        console.error('Failed to parse workflow JSON:', e);
      }
    }

    // Extract message (text before or after JSON)
    let messageText = content;
    if (workflowMatch) {
      messageText = content.replace(/```json\n[\s\S]*?\n```/, '').trim();
    }

    return {
      message: messageText || "Here's the workflow I've created based on your description:",
      workflow: workflow
    };
  } catch (error) {
    console.error('LLM API error:', error);
    throw new Error(`AI processing failed: ${error.message}`);
  }
}

// Analyze page structure for workflow creation
export async function analyzePage(pageInfo) {
  const openai = getClient();
  const model = getModel();

  const prompt = `Analyze this web page structure and identify the main interactive elements:

URL: ${pageInfo.url}
Title: ${pageInfo.title}

Forms: ${JSON.stringify(pageInfo.forms, null, 2)}
Buttons: ${JSON.stringify(pageInfo.buttons, null, 2)}
Inputs: ${JSON.stringify(pageInfo.inputs, null, 2)}

Provide a brief summary of:
1. What this page appears to be for
2. The main actions a user can take
3. Key input fields and their purposes`;

  const response = await openai.chat.completions.create({
    model: model,
    max_tokens: 1024,
    messages: [{
      role: 'user',
      content: prompt
    }]
  });

  return response.choices[0].message.content;
}

// List available models (for future settings UI)
export async function listAvailableModels() {
  // Popular models on OpenRouter
  return [
    { id: 'anthropic/claude-sonnet-4', name: 'Claude Sonnet 4' },
    { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet' },
    { id: 'openai/gpt-4o', name: 'GPT-4o' },
    { id: 'openai/gpt-4o-mini', name: 'GPT-4o Mini' },
    { id: 'google/gemini-2.0-flash-exp', name: 'Gemini 2.0 Flash' },
    { id: 'meta-llama/llama-3.3-70b-instruct', name: 'Llama 3.3 70B' },
    { id: 'deepseek/deepseek-chat', name: 'DeepSeek Chat' }
  ];
}
