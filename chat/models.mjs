import { readdir, readFile } from 'fs/promises';
import { homedir } from 'os';
import { join } from 'path';
import { getCodexProfile } from './codex-profile.mjs';

const CLAUDE_MODELS = [
  { id: 'sonnet', label: 'Sonnet 4.6' },
  { id: 'opus', label: 'Opus 4.6' },
  { id: 'haiku', label: 'Haiku 4.5' },
];

let codexModelsCache = null;
let claudeModelsCache = null;

export async function getModelsForTool(toolId) {
  if (toolId === 'claude') {
    return getClaudeModels();
  }

  if (toolId === 'codex') {
    return getCodexModels();
  }

  return {
    models: [],
    effortLevels: null,
    defaultModel: null,
    reasoning: { kind: 'none', label: 'Thinking' },
  };
}

async function getClaudeModels() {
  if (claudeModelsCache) {
    return claudeModelsCache;
  }

  const discoveredModels = await discoverClaudeModels();
  const aliasModels = [...CLAUDE_MODELS];
  const merged = [...aliasModels];
  const seen = new Set(aliasModels.map((model) => model.id));

  for (const model of discoveredModels) {
    if (seen.has(model.id)) continue;
    seen.add(model.id);
    merged.push(model);
  }

  claudeModelsCache = {
    models: merged,
    effortLevels: null,
    defaultModel: null,
    reasoning: { kind: 'toggle', label: 'Thinking' },
  };
  return claudeModelsCache;
}

async function discoverClaudeModels() {
  const discovered = new Map();

  for (const model of await readClaudeStatsModels()) {
    discovered.set(model.id, model);
  }

  for (const model of await readClaudeSessionModels()) {
    if (!discovered.has(model.id)) {
      discovered.set(model.id, model);
    }
  }

  return [...discovered.values()];
}

async function readClaudeStatsModels() {
  try {
    const raw = await readFile(join(homedir(), '.claude', 'stats-cache.json'), 'utf-8');
    const stats = JSON.parse(raw);
    const ids = new Set();
    for (const entry of stats.dailyModelTokens || []) {
      for (const modelId of Object.keys(entry.tokensByModel || {})) {
        if (isClaudeFullModelId(modelId)) ids.add(modelId);
      }
    }
    return [...ids].map((id) => ({ id, label: formatClaudeModelLabel(id) }));
  } catch {
    return [];
  }
}

async function readClaudeSessionModels() {
  const sessionRoot = join(homedir(), '.claude', 'projects');
  try {
    const projectDirs = await readdir(sessionRoot, { withFileTypes: true });
    const recentFiles = [];
    for (const projectDir of projectDirs.slice(-20)) {
      if (!projectDir.isDirectory()) continue;
      const projectPath = join(sessionRoot, projectDir.name);
      const names = await readdir(projectPath);
      for (const name of names) {
        if (name.endsWith('.jsonl')) {
          recentFiles.push(join(projectPath, name));
        }
      }
    }
    const ids = new Set();
    for (const filePath of recentFiles.slice(-60)) {
      try {
        const text = await readFile(filePath, 'utf-8');
        for (const line of text.split('\n')) {
          if (!line.includes('"model"')) continue;
          try {
            const entry = JSON.parse(line);
            const modelId = entry?.message?.model;
            if (isClaudeFullModelId(modelId)) ids.add(modelId);
          } catch {}
        }
      } catch {}
    }
    return [...ids].map((id) => ({ id, label: formatClaudeModelLabel(id) }));
  } catch {
    return [];
  }
}

function isClaudeFullModelId(value) {
  return /^claude-(sonnet|opus|haiku)-/i.test(String(value || '').trim());
}

function formatClaudeModelLabel(modelId) {
  const normalized = String(modelId || '').trim();
  const aliasMatch = normalized.match(/^claude-(sonnet|opus|haiku)-(\d)-(\d)/i);
  if (aliasMatch) {
    const [, family, major, minor] = aliasMatch;
    const familyLabel = family.charAt(0).toUpperCase() + family.slice(1).toLowerCase();
    return `${familyLabel} ${major}.${minor}`;
  }
  return normalized;
}

const CODEX_MODELS_TTL_MS = 10 * 60 * 1000;
const CODEX_FALLBACK_EFFORTS = ['low', 'medium', 'high', 'xhigh'];

function codexModelsPayload(models, defaultModel) {
  const effortLevels = [...new Set(models.flatMap((model) => model.effortLevels || []))];
  return {
    models,
    effortLevels: effortLevels.length ? effortLevels : CODEX_FALLBACK_EFFORTS,
    defaultModel: defaultModel || null,
    reasoning: {
      kind: 'enum',
      label: 'Thinking',
      levels: effortLevels.length ? effortLevels : CODEX_FALLBACK_EFFORTS,
      default: 'high',
    },
  };
}

// ChatGPT-login mode: Codex keeps its own model list in ~/.codex/models_cache.json.
async function readCodexModelsCache() {
  try {
    const raw = await readFile(join(homedir(), '.codex', 'models_cache.json'), 'utf-8');
    const data = JSON.parse(raw);
    return (data.models || [])
      .filter((model) => model.visibility === 'list')
      .map((model) => ({
        id: model.slug,
        label: model.display_name,
        defaultEffort: model.default_reasoning_level || 'high',
        effortLevels: (model.supported_reasoning_levels || []).map((level) => level.effort),
      }));
  } catch {
    return [];
  }
}

function codexModelRank(id) {
  const family = id.startsWith('gpt-') ? 0 : id.startsWith('gemini-') ? 1 : 2;
  const version = (id.match(/^[a-z]+-v?(\d+(?:\.\d+)*)/) || [null, '0'])[1].split('.').map(Number);
  return { family, version };
}

function compareCodexModels(a, b) {
  const ra = codexModelRank(a.id);
  const rb = codexModelRank(b.id);
  if (ra.family !== rb.family) return ra.family - rb.family;
  for (let i = 0; i < Math.max(ra.version.length, rb.version.length); i++) {
    const diff = (rb.version[i] || 0) - (ra.version[i] || 0);
    if (diff) return diff;
  }
  return a.id.localeCompare(b.id);
}

// API mode: list the models served by the active Codex provider (base_url + env_key).
async function readProviderModels(profile) {
  if (!profile.baseUrl) return [];
  const apiKey = process.env[profile.envKey || 'OPENAI_API_KEY'];
  if (!apiKey) return [];
  try {
    const res = await fetch(`${profile.baseUrl.replace(/\/+$/, '')}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.data || [])
      .map((model) => model.id)
      // Codex needs model metadata (a model_catalog_json profile) for non-OpenAI families,
      // so only GPT models are offered here; others stay available through their own profiles.
      .filter((id) => /^gpt-/.test(id) && !/oss|image|embed|tts|whisper|auto-review/.test(id))
      .map((id) => ({
        id,
        label: id,
        defaultEffort: 'high',
        effortLevels: CODEX_FALLBACK_EFFORTS,
      }))
      .sort(compareCodexModels);
  } catch {
    return [];
  }
}

// Models declared in the model_catalog_json of the native oneapi/mimo profiles.
async function readProfileCatalogModels() {
  const found = [];
  for (const profile of ['oneapi', 'mimo']) {
    try {
      const config = await readFile(join(homedir(), '.codex', `${profile}.config.toml`), 'utf-8');
      const catalogPath = config.match(/^model_catalog_json\s*=\s*"([^"]+)"/m)?.[1];
      if (!catalogPath) continue;
      const catalog = JSON.parse(await readFile(catalogPath, 'utf-8'));
      for (const model of catalog.models || []) {
        if (model.visibility !== 'list') continue;
        found.push({
          id: model.slug,
          label: model.display_name || model.slug,
          defaultEffort: model.default_reasoning_level || 'high',
          effortLevels: (model.supported_reasoning_levels || []).map((level) => level.effort),
        });
      }
    } catch {}
  }
  return found.sort(compareCodexModels);
}

async function getCodexModels() {
  if (codexModelsCache && Date.now() - codexModelsCache.at < CODEX_MODELS_TTL_MS) {
    return codexModelsCache.payload;
  }

  const profile = getCodexProfile();
  let models = await readCodexModelsCache();
  if (models.length === 0) models = await readProviderModels(profile);
  const seen = new Set(models.map((model) => model.id));
  for (const model of await readProfileCatalogModels()) {
    if (!seen.has(model.id)) models.push(model);
  }
  const payload = codexModelsPayload(models, profile.model);
  // Do not cache an empty result: the provider may only be temporarily unreachable.
  if (models.length > 0) codexModelsCache = { at: Date.now(), payload };
  return payload;
}
