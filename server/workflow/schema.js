// Workflow JSON Schema and Validation

export const STEP_TYPES = [
  'navigate',
  'click',
  'input',
  'waitForElement',
  'extract',
  'extractAll',
  'scroll',
  'wait',
  'conditional',
  'screenshot'
];

export const PARAMETER_TYPES = ['text', 'number', 'select', 'boolean'];

// Validate a workflow object
export function validateWorkflow(workflow) {
  const errors = [];

  // Required fields
  if (!workflow.name || typeof workflow.name !== 'string') {
    errors.push('Workflow must have a name');
  }

  if (!workflow.steps || !Array.isArray(workflow.steps)) {
    errors.push('Workflow must have a steps array');
  }

  // Validate steps
  if (workflow.steps) {
    workflow.steps.forEach((step, index) => {
      const stepErrors = validateStep(step, index);
      errors.push(...stepErrors);
    });
  }

  // Validate parameters
  if (workflow.parameters) {
    if (!Array.isArray(workflow.parameters)) {
      errors.push('Parameters must be an array');
    } else {
      workflow.parameters.forEach((param, index) => {
        const paramErrors = validateParameter(param, index);
        errors.push(...paramErrors);
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

// Validate a single step
function validateStep(step, index) {
  const errors = [];
  const prefix = `Step ${index + 1}`;

  if (!step.type) {
    errors.push(`${prefix}: Missing type`);
    return errors;
  }

  if (!STEP_TYPES.includes(step.type)) {
    errors.push(`${prefix}: Invalid type "${step.type}"`);
    return errors;
  }

  switch (step.type) {
    case 'navigate':
      if (!step.url) {
        errors.push(`${prefix}: navigate requires url`);
      }
      break;

    case 'click':
    case 'waitForElement':
      if (!step.selector) {
        errors.push(`${prefix}: ${step.type} requires selector`);
      }
      break;

    case 'input':
      if (!step.selector) {
        errors.push(`${prefix}: input requires selector`);
      }
      if (step.value === undefined) {
        errors.push(`${prefix}: input requires value`);
      }
      break;

    case 'extract':
      if (!step.selector) {
        errors.push(`${prefix}: extract requires selector`);
      }
      if (!step.outputKey) {
        errors.push(`${prefix}: extract requires outputKey`);
      }
      break;

    case 'extractAll':
      if (!step.selector) {
        errors.push(`${prefix}: extractAll requires selector`);
      }
      if (!step.outputKey) {
        errors.push(`${prefix}: extractAll requires outputKey`);
      }
      break;

    case 'scroll':
      if (!step.selector && step.y === undefined) {
        errors.push(`${prefix}: scroll requires selector or y position`);
      }
      break;

    case 'wait':
      if (!step.duration || typeof step.duration !== 'number') {
        errors.push(`${prefix}: wait requires duration in milliseconds`);
      }
      break;

    case 'conditional':
      if (!step.selector) {
        errors.push(`${prefix}: conditional requires selector`);
      }
      if (step.ifTrue && !Array.isArray(step.ifTrue)) {
        errors.push(`${prefix}: ifTrue must be an array of steps`);
      }
      if (step.ifFalse && !Array.isArray(step.ifFalse)) {
        errors.push(`${prefix}: ifFalse must be an array of steps`);
      }
      break;
  }

  return errors;
}

// Validate a parameter definition
function validateParameter(param, index) {
  const errors = [];
  const prefix = `Parameter ${index + 1}`;

  if (!param.id || typeof param.id !== 'string') {
    errors.push(`${prefix}: Missing or invalid id`);
  }

  if (!param.name || typeof param.name !== 'string') {
    errors.push(`${prefix}: Missing or invalid name`);
  }

  if (!param.type || !PARAMETER_TYPES.includes(param.type)) {
    errors.push(`${prefix}: Invalid type. Must be one of: ${PARAMETER_TYPES.join(', ')}`);
  }

  if (param.type === 'select' && (!param.options || !Array.isArray(param.options))) {
    errors.push(`${prefix}: select type requires options array`);
  }

  return errors;
}

// Sanitize selector to prevent injection
export function sanitizeSelector(selector) {
  if (typeof selector !== 'string') return null;

  // Remove potentially dangerous patterns
  const dangerous = [
    /javascript:/gi,
    /on\w+=/gi,
    /<script/gi,
    /document\./gi,
    /window\./gi,
    /eval\(/gi
  ];

  for (const pattern of dangerous) {
    if (pattern.test(selector)) {
      return null;
    }
  }

  return selector;
}

// Extract parameter references from a string
export function extractParameterRefs(str) {
  const refs = [];
  const regex = /\{\{(\w+)\}\}/g;
  let match;

  while ((match = regex.exec(str)) !== null) {
    refs.push(match[1]);
  }

  return refs;
}

// Check if all referenced parameters are defined
export function validateParameterRefs(workflow) {
  const definedParams = new Set(
    (workflow.parameters || []).map(p => p.id)
  );

  const errors = [];

  function checkStep(step, path) {
    if (step.value) {
      const refs = extractParameterRefs(step.value);
      for (const ref of refs) {
        if (!definedParams.has(ref)) {
          errors.push(`${path}: References undefined parameter "{{${ref}}}"`);
        }
      }
    }
    if (step.url) {
      const refs = extractParameterRefs(step.url);
      for (const ref of refs) {
        if (!definedParams.has(ref)) {
          errors.push(`${path}: References undefined parameter "{{${ref}}}"`);
        }
      }
    }
    if (step.ifTrue) {
      step.ifTrue.forEach((s, i) => checkStep(s, `${path}.ifTrue[${i}]`));
    }
    if (step.ifFalse) {
      step.ifFalse.forEach((s, i) => checkStep(s, `${path}.ifFalse[${i}]`));
    }
  }

  workflow.steps.forEach((step, i) => checkStep(step, `steps[${i}]`));

  return errors;
}
