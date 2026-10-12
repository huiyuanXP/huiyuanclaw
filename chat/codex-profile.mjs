import { readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

// Minimal reader for the active Codex profile (~/.codex/config.toml).
// Only the top-level model/model_provider keys and the selected provider's
// base_url/env_key are needed, so a full TOML parser is not required.

const CODEX_HOME = process.env.CODEX_HOME || join(homedir(), '.codex');

function readConfig() {
  try {
    return readFileSync(join(CODEX_HOME, 'config.toml'), 'utf8');
  } catch {
    return '';
  }
}

function stringValue(text, key) {
  const match = text.match(new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, 'm'));
  return match ? match[1] : null;
}

export function getCodexProfile() {
  const text = readConfig();
  const topLevel = text.split(/^\[/m)[0];
  const model = stringValue(topLevel, 'model');
  const provider = stringValue(topLevel, 'model_provider');
  let baseUrl = null;
  let envKey = null;
  if (provider) {
    const section = text.split(new RegExp(`^\\[model_providers\\.${provider}\\]\\s*$`, 'm'))[1];
    if (section) {
      const body = section.split(/^\[/m)[0];
      baseUrl = stringValue(body, 'base_url');
      envKey = stringValue(body, 'env_key');
    }
  }
  return { model, provider, baseUrl, envKey };
}
