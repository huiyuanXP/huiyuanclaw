import { readFileSync, existsSync } from 'fs';
import { UI_SETTINGS_FILE } from './config.mjs';
import { getCodexProfile } from '../chat/codex-profile.mjs';

// Default to the model of the active Codex profile instead of a hard-coded name.
const PROFILE_MODEL = getCodexProfile().model || 'gpt-5.5';

export const DEFAULT_CHAT_SETTINGS = {
  defaultTool: 'codex',
  codexModel: PROFILE_MODEL,
  claudeModel: 'opus[1m]',
  namingTool: 'codex',
  namingModel: process.env.REMOTELAB_NAMING_MODEL || PROFILE_MODEL,
  // New sessions created with a bare name get a folder under this root.
  projectRoot: process.env.REMOTELAB_PROJECT_ROOT || '',
};

export const DEFAULT_AUTOMATION_SETTINGS = {
  workflowTool: 'codex',
  workflowModel: PROFILE_MODEL,
  workflowForceModel: false,
  sessionMessageTool: 'inherit',
  sessionMessageModel: PROFILE_MODEL,
  sessionMessageForceModel: false,
};

export const DEFAULT_AUTOMATION_OVERRIDES = {
  workflowOverrides: {},
  scheduleOverrides: {},
};

function mergeNamedOverrides(raw = {}, defaults = {}) {
  const merged = {};
  for (const [key, value] of Object.entries(raw || {})) {
    merged[key] = {
      ...defaults,
      ...(value || {}),
    };
  }
  return merged;
}

function mergeSettings(raw = {}) {
  return {
    ...raw,
    chatDefaults: {
      ...DEFAULT_CHAT_SETTINGS,
      ...(raw.chatDefaults || {}),
    },
    automationDefaults: {
      ...DEFAULT_AUTOMATION_SETTINGS,
      ...(raw.automationDefaults || {}),
    },
    automationOverrides: {
      ...DEFAULT_AUTOMATION_OVERRIDES,
      workflowOverrides: mergeNamedOverrides(raw.automationOverrides?.workflowOverrides),
      scheduleOverrides: mergeNamedOverrides(raw.automationOverrides?.scheduleOverrides),
    },
  };
}

export function loadRuntimeSettings() {
  try {
    if (!existsSync(UI_SETTINGS_FILE)) {
      return mergeSettings({});
    }
    const raw = JSON.parse(readFileSync(UI_SETTINGS_FILE, 'utf8'));
    return mergeSettings(raw);
  } catch {
    return mergeSettings({});
  }
}

export function getChatSettings() {
  return loadRuntimeSettings().chatDefaults;
}

export function getAutomationSettings() {
  return loadRuntimeSettings().automationDefaults;
}

export function getAutomationOverrides() {
  return loadRuntimeSettings().automationOverrides;
}
