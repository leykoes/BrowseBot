// BrowseBot Content Script
// Runs on all pages to enable workflow execution and page analysis

console.log('BrowseBot content script loaded');

// Listen for messages from background/popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    case 'execute_workflow':
      executeWorkflow(message.workflow, message.params)
        .then(result => sendResponse(result))
        .catch(error => sendResponse({ success: false, error: error.message }));
      return true; // Async response

    case 'get_page_info':
      sendResponse(getPageInfo());
      return true;

    case 'highlight_element':
      highlightElement(message.selector);
      sendResponse({ success: true });
      return true;

    case 'start_element_picker':
      startElementPicker(sendResponse);
      return true; // Keep channel open
  }
});

// Get page information for AI analysis
function getPageInfo() {
  const info = {
    url: window.location.href,
    title: document.title,
    forms: [],
    buttons: [],
    inputs: [],
    links: [],
    interactiveElements: []
  };

  // Find forms
  document.querySelectorAll('form').forEach((form, index) => {
    info.forms.push({
      id: form.id || `form-${index}`,
      action: form.action,
      method: form.method,
      inputs: Array.from(form.querySelectorAll('input, textarea, select')).map(input => ({
        type: input.type || input.tagName.toLowerCase(),
        name: input.name,
        id: input.id,
        placeholder: input.placeholder,
        selector: generateSelector(input)
      }))
    });
  });

  // Find buttons
  document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]').forEach((btn, index) => {
    const text = btn.textContent?.trim() || btn.value || '';
    if (text) {
      info.buttons.push({
        text: text.substring(0, 50),
        id: btn.id,
        selector: generateSelector(btn),
        type: btn.type || 'button'
      });
    }
  });

  // Find standalone inputs
  document.querySelectorAll('input:not(form input), textarea:not(form textarea)').forEach((input, index) => {
    info.inputs.push({
      type: input.type || 'text',
      name: input.name,
      id: input.id,
      placeholder: input.placeholder,
      selector: generateSelector(input)
    });
  });

  // Find important links
  document.querySelectorAll('a[href]').forEach((link, index) => {
    const text = link.textContent?.trim();
    if (text && text.length > 2 && text.length < 100) {
      info.links.push({
        text: text,
        href: link.href,
        selector: generateSelector(link)
      });
    }
  });

  // Find other interactive elements
  document.querySelectorAll('[onclick], [data-action], [tabindex="0"]').forEach((el, index) => {
    if (!['BUTTON', 'A', 'INPUT', 'TEXTAREA'].includes(el.tagName)) {
      info.interactiveElements.push({
        tag: el.tagName.toLowerCase(),
        text: el.textContent?.trim().substring(0, 50),
        selector: generateSelector(el)
      });
    }
  });

  // Limit arrays to prevent huge payloads
  info.buttons = info.buttons.slice(0, 30);
  info.links = info.links.slice(0, 50);
  info.inputs = info.inputs.slice(0, 20);
  info.interactiveElements = info.interactiveElements.slice(0, 20);

  return info;
}

// Generate a robust CSS selector for an element
function generateSelector(element) {
  // Try ID first
  if (element.id) {
    return `#${CSS.escape(element.id)}`;
  }

  // Try unique attributes
  const uniqueAttrs = ['data-testid', 'data-cy', 'data-test', 'name', 'aria-label'];
  for (const attr of uniqueAttrs) {
    const value = element.getAttribute(attr);
    if (value) {
      const selector = `${element.tagName.toLowerCase()}[${attr}="${CSS.escape(value)}"]`;
      if (document.querySelectorAll(selector).length === 1) {
        return selector;
      }
    }
  }

  // Try class combination
  if (element.className && typeof element.className === 'string') {
    const classes = element.className.split(' ').filter(c => c && !c.match(/^(hover|active|focus|selected)/));
    if (classes.length > 0) {
      const selector = `${element.tagName.toLowerCase()}.${classes.slice(0, 3).map(c => CSS.escape(c)).join('.')}`;
      if (document.querySelectorAll(selector).length === 1) {
        return selector;
      }
    }
  }

  // Build path from ancestors
  const path = [];
  let current = element;
  while (current && current !== document.body) {
    let selector = current.tagName.toLowerCase();

    if (current.id) {
      selector = `#${CSS.escape(current.id)}`;
      path.unshift(selector);
      break;
    }

    const parent = current.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(c => c.tagName === current.tagName);
      if (siblings.length > 1) {
        const index = siblings.indexOf(current) + 1;
        selector += `:nth-of-type(${index})`;
      }
    }

    path.unshift(selector);
    current = parent;
  }

  return path.join(' > ');
}

// Execute workflow steps
async function executeWorkflow(workflow, params) {
  const outputs = {};

  try {
    for (const step of workflow.steps) {
      console.log('Executing step:', step.type, step);
      await executeStep(step, params, outputs);
    }

    return {
      success: true,
      outputs: outputs
    };
  } catch (error) {
    console.error('Workflow execution error:', error);
    return {
      success: false,
      error: error.message,
      outputs: outputs
    };
  }
}

// Execute a single workflow step
async function executeStep(step, params, outputs) {
  switch (step.type) {
    case 'navigate':
      window.location.href = interpolate(step.url, params);
      await waitForNavigation();
      break;

    case 'click':
      const clickEl = await waitForElement(step.selector, step.timeout || 10000);
      clickEl.click();
      break;

    case 'input':
      const inputEl = await waitForElement(step.selector, step.timeout || 10000);
      inputEl.value = '';
      inputEl.focus();
      const value = interpolate(step.value, params);
      // Type character by character for better compatibility
      for (const char of value) {
        inputEl.value += char;
        inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, data: char }));
        await sleep(10);
      }
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
      break;

    case 'waitForElement':
      await waitForElement(step.selector, step.timeout || 10000);
      break;

    case 'extract':
      const extractEl = await waitForElement(step.selector, step.timeout || 5000);
      if (step.attribute) {
        outputs[step.outputKey] = extractEl.getAttribute(step.attribute);
      } else {
        outputs[step.outputKey] = extractEl.textContent?.trim();
      }
      break;

    case 'extractAll':
      const elements = document.querySelectorAll(step.selector);
      outputs[step.outputKey] = Array.from(elements).map(el => {
        if (step.attribute) {
          return el.getAttribute(step.attribute);
        }
        return el.textContent?.trim();
      });
      break;

    case 'scroll':
      if (step.selector) {
        const scrollEl = await waitForElement(step.selector, step.timeout || 5000);
        scrollEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        window.scrollTo({
          top: step.y || 0,
          left: step.x || 0,
          behavior: 'smooth'
        });
      }
      await sleep(500);
      break;

    case 'wait':
      await sleep(step.duration || 1000);
      break;

    case 'screenshot':
      // Screenshot is handled by the background script
      break;

    case 'conditional':
      const exists = document.querySelector(step.selector) !== null;
      const branch = exists ? step.ifTrue : step.ifFalse;
      if (branch) {
        for (const subStep of branch) {
          await executeStep(subStep, params, outputs);
        }
      }
      break;

    default:
      console.warn('Unknown step type:', step.type);
  }
}

// Wait for an element to appear in DOM
function waitForElement(selector, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const element = document.querySelector(selector);
    if (element) {
      resolve(element);
      return;
    }

    const observer = new MutationObserver((mutations, obs) => {
      const element = document.querySelector(selector);
      if (element) {
        obs.disconnect();
        clearTimeout(timeoutId);
        resolve(element);
      }
    });

    const timeoutId = setTimeout(() => {
      observer.disconnect();
      reject(new Error(`Element not found: ${selector}`));
    }, timeout);

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  });
}

// Wait for navigation/page load
function waitForNavigation() {
  return new Promise(resolve => {
    if (document.readyState === 'complete') {
      resolve();
    } else {
      window.addEventListener('load', resolve, { once: true });
    }
  });
}

// Sleep helper
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Interpolate variables in string
function interpolate(str, params) {
  if (!str || !params) return str;
  return str.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return params[key] !== undefined ? params[key] : match;
  });
}

// Highlight element for visual feedback
function highlightElement(selector) {
  // Remove existing highlights
  document.querySelectorAll('.browsebot-highlight').forEach(el => el.remove());

  const element = document.querySelector(selector);
  if (!element) return;

  const rect = element.getBoundingClientRect();
  const highlight = document.createElement('div');
  highlight.className = 'browsebot-highlight';
  highlight.style.cssText = `
    position: fixed;
    top: ${rect.top}px;
    left: ${rect.left}px;
    width: ${rect.width}px;
    height: ${rect.height}px;
    border: 2px solid #0088cc;
    background: rgba(0, 136, 204, 0.1);
    pointer-events: none;
    z-index: 999999;
    border-radius: 4px;
    transition: all 0.3s ease;
  `;
  document.body.appendChild(highlight);

  // Remove after delay
  setTimeout(() => {
    highlight.style.opacity = '0';
    setTimeout(() => highlight.remove(), 300);
  }, 2000);
}

// Element picker for workflow creation
let pickerActive = false;
let pickerCallback = null;

function startElementPicker(callback) {
  if (pickerActive) return;
  pickerActive = true;
  pickerCallback = callback;

  document.body.style.cursor = 'crosshair';

  const overlay = document.createElement('div');
  overlay.id = 'browsebot-picker-overlay';
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    z-index: 999998;
    background: transparent;
  `;
  document.body.appendChild(overlay);

  const hoverBox = document.createElement('div');
  hoverBox.id = 'browsebot-hover-box';
  hoverBox.style.cssText = `
    position: fixed;
    border: 2px dashed #0088cc;
    background: rgba(0, 136, 204, 0.1);
    pointer-events: none;
    z-index: 999999;
    display: none;
  `;
  document.body.appendChild(hoverBox);

  const handleMove = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (el && el !== overlay && el !== hoverBox) {
      const rect = el.getBoundingClientRect();
      hoverBox.style.display = 'block';
      hoverBox.style.top = `${rect.top}px`;
      hoverBox.style.left = `${rect.left}px`;
      hoverBox.style.width = `${rect.width}px`;
      hoverBox.style.height = `${rect.height}px`;
    }
  };

  const handleClick = (e) => {
    e.preventDefault();
    e.stopPropagation();

    overlay.style.pointerEvents = 'none';
    const el = document.elementFromPoint(e.clientX, e.clientY);
    overlay.style.pointerEvents = 'auto';

    if (el && el !== overlay && el !== hoverBox) {
      const selector = generateSelector(el);
      cleanup();
      if (pickerCallback) {
        pickerCallback({ selector, element: el.tagName, text: el.textContent?.trim().substring(0, 50) });
      }
    }
  };

  const handleKeydown = (e) => {
    if (e.key === 'Escape') {
      cleanup();
      if (pickerCallback) {
        pickerCallback({ cancelled: true });
      }
    }
  };

  const cleanup = () => {
    pickerActive = false;
    document.body.style.cursor = '';
    overlay.remove();
    hoverBox.remove();
    document.removeEventListener('mousemove', handleMove);
    document.removeEventListener('click', handleClick, true);
    document.removeEventListener('keydown', handleKeydown);
  };

  document.addEventListener('mousemove', handleMove);
  document.addEventListener('click', handleClick, true);
  document.addEventListener('keydown', handleKeydown);
}
