let counter = 0;

export function createEvent(type, fields = {}) {
  counter += 1;
  return {
    type,
    id: `evt_${String(counter).padStart(6, '0')}`,
    timestamp: Date.now(),
    ...fields,
  };
}

export function resetCounter() {
  counter = 0;
}

export function messageEvent(role, content, images, attachments) {
  const fields = { role, content };
  if (images && images.length > 0) fields.images = images;
  if (attachments && attachments.length > 0) fields.attachments = attachments;
  return createEvent('message', fields);
}

export function toolUseEvent(toolName, toolInput) {
  return createEvent('tool_use', { role: 'assistant', toolName, toolInput });
}

export function toolResultEvent(toolName, output, exitCode) {
  return createEvent('tool_result', { role: 'system', toolName, output, exitCode });
}

export function fileChangeEvent(filePath, changeType) {
  return createEvent('file_change', { role: 'system', filePath, changeType });
}

export function reasoningEvent(content) {
  return createEvent('reasoning', { role: 'assistant', content });
}

export function statusEvent(content, extra = {}) {
  return createEvent('status', { role: 'system', content, ...extra });
}

export function usageEvent(inputTokens, outputTokens, cacheCreationTokens = 0, cacheReadTokens = 0, extra = {}) {
  return createEvent('usage', { role: 'system', inputTokens, outputTokens, cacheCreationTokens, cacheReadTokens, ...extra });
}

export function sessionErrorEvent(message) {
  return createEvent('session_error', { role: 'system', content: message });
}

export function questionEvent(questions, toolUseId) {
  return createEvent('question', { role: 'assistant', questions, toolUseId });
}

export function planApprovalEvent(plan, allowedPrompts, toolUseId) {
  return createEvent('plan_approval', { role: 'assistant', plan, allowedPrompts, toolUseId });
}

export function compactEvent(oldSessionId, newSessionId, summary) {
  return createEvent('compact', { role: 'system', oldSessionId, newSessionId, summary });
}

export function restartInterruptEvent() {
  return createEvent('restart_interrupt', { role: 'system', content: 'Server is restarting. This session will be automatically resumed.' });
}

export function restartResumeEvent() {
  return createEvent('restart_resume', { role: 'system', content: 'Server restarted. Continuing your work...' });
}

export function systemNotificationEvent(text) {
  return createEvent('system_notification', { role: 'system', content: text });
}
