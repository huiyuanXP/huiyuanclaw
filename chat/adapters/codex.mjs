import { fileURLToPath } from 'url';
import {
  messageEvent, toolUseEvent, toolResultEvent,
  fileChangeEvent, reasoningEvent, statusEvent, usageEvent,
} from '../normalizer.mjs';
import { buildAgentContext } from '../agent-context.mjs';

/**
 * Codex CLI adapter.
 *
 * When run with `codex exec <prompt> --json`, stdout emits JSONL.
 * Each line is a JSON object with a `type` field.
 *
 * Event types:
 *   thread.started  — { type, thread_id }
 *   turn.started    — { type }
 *   turn.completed  — { type, usage: { input_tokens, cached_input_tokens, output_tokens } }
 *   turn.failed     — { type, error: { message } }
 *   item.started    — { type, item: ThreadItem }
 *   item.updated    — { type, item: ThreadItem }
 *   item.completed  — { type, item: ThreadItem }
 *   error           — { type, message }
 *
 * ThreadItem types:
 *   agent_message      — { id, type, text }
 *   reasoning          — { id, type, text }
 *   command_execution  — { id, type, command, aggregated_output, exit_code, status }
 *   file_change        — { id, type, changes: [{ path, kind }], status }
 *   mcp_tool_call      — { id, type, server, tool, arguments, result, error, status }
 *   web_search         — { id, type, query }
 *   todo_list          — { id, type, items: [{ text, completed }] }
 *   error              — { id, type, message }
 */
function promptSnippet(prompt) {
  if (!prompt) return '';
  const s = prompt.replace(/\n+/g, ' ').trim();
  return s.length > 80 ? s.slice(0, 80) + '…' : s;
}

function errorStatusEvent(content, extra = {}) {
  const isSoftWarning = /Skill descriptions were shortened/i.test(String(content || ''));
  return statusEvent(content, {
    severity: isSoftWarning ? 'warning' : 'error',
    canCompact: !isSoftWarning,
    ...extra,
  });
}

export function createCodexAdapter({ prompt } = {}) {
  let latestTokenCountInfo = null;
  let contextCompactedEmitted = false;

  function markContextCompacted(events) {
    if (contextCompactedEmitted) return;
    contextCompactedEmitted = true;
    events.push(statusEvent('Codex native context compacted'));
  }

  function parseCodexEventMessage(payload, events) {
    if (!payload || typeof payload !== 'object') return;
    if (payload.type === 'token_count' && payload.info) {
      latestTokenCountInfo = payload.info;
      return;
    }
    if (payload.type === 'context_compacted') {
      markContextCompacted(events);
    }
  }

  function buildUsageEvent(rawUsage) {
    const last = latestTokenCountInfo?.last_token_usage;
    if (last) {
      return usageEvent(
        last.input_tokens || 0,
        last.output_tokens || 0,
        0,
        last.cached_input_tokens || 0,
        {
          source: 'codex',
          tokenCountSource: 'event_msg',
          modelContextWindow: latestTokenCountInfo.model_context_window || 0,
          reasoningOutputTokens: last.reasoning_output_tokens || 0,
          totalTokenUsage: latestTokenCountInfo.total_token_usage || null,
          rawUsage,
        },
      );
    }

    const uncachedInputTokens = Math.max(
      0,
      (rawUsage.input_tokens || 0) - (rawUsage.cached_input_tokens || 0),
    );
    return usageEvent(
      uncachedInputTokens || rawUsage.input_tokens || 0,
      rawUsage.output_tokens || 0,
      0,
      rawUsage.cached_input_tokens || 0,
      {
        source: 'codex',
        tokenCountSource: 'turn.completed_approx',
        display: false,
        reasoningOutputTokens: rawUsage.reasoning_output_tokens || 0,
        rawUsage,
      },
    );
  }

  return {
    parseLine(line) {
      const trimmed = line.trim();
      if (!trimmed) return [];

      let obj;
      try {
        obj = JSON.parse(trimmed);
      } catch {
        return [];
      }

      const events = [];

      switch (obj.type) {
        case 'thread.started': {
          const snippet = promptSnippet(prompt);
          const label = snippet ? `Thread started — ${snippet}` : `Thread started`;
          events.push(statusEvent(label));
          break;
        }

        case 'turn.started':
          events.push(statusEvent('thinking'));
          break;

        case 'turn.completed':
          if (obj.usage) {
            events.push(buildUsageEvent(obj.usage));
          }
          events.push(statusEvent('completed'));
          break;

        case 'turn.failed':
          events.push(errorStatusEvent(`error: ${obj.error?.message || 'unknown error'}`));
          break;

        case 'item.started':
        case 'item.updated':
          // For in-progress items, emit status updates
          if (obj.item) {
            const item = obj.item;
            if (item.type === 'command_execution' && item.status === 'in_progress') {
              events.push(toolUseEvent('bash', item.command || ''));
            }
          }
          break;

        case 'item.completed':
          if (obj.item) {
            events.push(...parseItem(obj.item));
          }
          break;

        case 'error':
          events.push(errorStatusEvent(`error: ${obj.message || 'unknown error'}`));
          break;

        case 'event_msg':
          parseCodexEventMessage(obj.payload, events);
          break;

        case 'compacted':
          markContextCompacted(events);
          break;

        default:
          break;
      }

      return events;
    },

    flush() {
      return [];
    },
  };
}

function parseItem(item) {
  const events = [];

  switch (item.type) {
    case 'agent_message':
      events.push(messageEvent('assistant', item.text || ''));
      break;

    case 'reasoning':
      events.push(reasoningEvent(item.text || ''));
      break;

    case 'command_execution':
      events.push(toolUseEvent('bash', item.command || ''));
      if (item.status === 'completed' || item.status === 'failed') {
        events.push(toolResultEvent(
          'bash',
          item.aggregated_output || '',
          item.exit_code ?? (item.status === 'failed' ? 1 : 0),
        ));
      }
      break;

    case 'file_change':
      if (Array.isArray(item.changes)) {
        for (const change of item.changes) {
          events.push(fileChangeEvent(change.path, change.kind));
        }
      }
      break;

    case 'mcp_tool_call': {
      const toolName = `${item.server}/${item.tool}`;
      events.push(toolUseEvent(toolName, JSON.stringify(item.arguments || {})));
      if (item.status === 'completed' || item.status === 'failed') {
        const output = item.error
          ? `Error: ${item.error.message}`
          : item.result
            ? JSON.stringify(item.result)
            : '';
        events.push(toolResultEvent(toolName, output, item.error ? 1 : 0));
      }
      break;
    }

    case 'web_search':
      events.push(toolUseEvent('web_search', item.query || ''));
      break;

    case 'todo_list':
      if (Array.isArray(item.items)) {
        const text = item.items
          .map(i => `${i.completed ? '[x]' : '[ ]'} ${i.text}`)
          .join('\n');
        events.push(messageEvent('assistant', text));
      }
      break;

    case 'error':
      events.push(errorStatusEvent(`error: ${item.message || 'unknown'}`));
      break;

    default:
      break;
  }

  return events;
}

/**
 * System instruction prepended to every Codex prompt to ensure
 * the model completes all work within a single turn.
 */
const CODEX_SYSTEM_PREFIX =
  'IMPORTANT: Complete ALL requested work in this single response. ' +
  'Do NOT stop after planning — execute every step (file creation, edits, commands) before finishing. ' +
  'Never say "I will do X next" and then end your turn without actually doing X.\n\n';

function parsePositiveIntEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const CODEX_MODEL_CONTEXT_WINDOW = parsePositiveIntEnv('REMOTELAB_CODEX_MODEL_CONTEXT_WINDOW', 1047576);
const CODEX_AUTO_COMPACT_RESERVE_TOKENS = parsePositiveIntEnv(
  'REMOTELAB_CODEX_AUTO_COMPACT_RESERVE_TOKENS',
  parsePositiveIntEnv('REMOTELAB_CODEX_AUTO_COMPACT_TOKEN_LIMIT', 105197),
);
const CODEX_AUTO_COMPACT_TRIGGER_TOKENS = parsePositiveIntEnv(
  'REMOTELAB_CODEX_AUTO_COMPACT_TRIGGER_TOKENS',
  Math.max(1, CODEX_MODEL_CONTEXT_WINDOW - CODEX_AUTO_COMPACT_RESERVE_TOKENS),
);
const CODEX_AGENT_MAX_THREADS = parsePositiveIntEnv('REMOTELAB_CODEX_AGENT_MAX_THREADS', 4);
const CODEX_WEB_SEARCH = process.env.REMOTELAB_CODEX_WEB_SEARCH || 'live';
const CODEX_THINKING_EFFORT = process.env.REMOTELAB_CODEX_THINKING_EFFORT || 'high';

const MCP_SERVER_PATH = fileURLToPath(new URL('../../mcp-server.mjs', import.meta.url));

function codexProfileForModel(model) {
  if (/^gemini-/.test(model)) return 'oneapi';
  if (/^mimo-/.test(model)) return 'mimo';
  return null;
}

function pushRemoteLabMcpOverrides(args) {
  args.push('-c', 'mcp_servers.remotelab.command="node"');
  args.push('-c', `mcp_servers.remotelab.args=[${JSON.stringify(MCP_SERVER_PATH)}]`);
  args.push('-c', 'mcp_servers.remotelab.env_vars=["REMOTELAB_SESSION_ID","CHAT_PORT"]');
  args.push('-c', 'mcp_servers.remotelab.tool_timeout_sec=660');
}

function pushCodexConfigOverrides(args) {
  args.push('-c', `model_context_window=${CODEX_MODEL_CONTEXT_WINDOW}`);
  args.push('-c', `model_auto_compact_token_limit=${CODEX_AUTO_COMPACT_TRIGGER_TOKENS}`);
  args.push('-c', `web_search="${CODEX_WEB_SEARCH}"`);
  args.push('-c', 'features.multi_agent=true');
  args.push('-c', `agents.max_threads=${CODEX_AGENT_MAX_THREADS}`);
  pushRemoteLabMcpOverrides(args);
}

/**
 * Build args for spawning Codex exec.
 */
export function buildCodexArgs(prompt, options = {}) {
  const args = ['exec'];

  args.push('--json');
  args.push('--dangerously-bypass-approvals-and-sandbox');
  pushCodexConfigOverrides(args);

  if (options.thinking) {
    args.push('-c', `model_reasoning_effort="${CODEX_THINKING_EFFORT}"`);
  }

  if (options.model) {
    // Non-OpenAI families live in their own native Codex profiles (provider + model catalog).
    const profile = codexProfileForModel(options.model);
    if (profile) args.push('-p', profile);
    // The MiMo gateway rejects the web_search tool; keep the profile's web_search = "disabled".
    if (profile === 'mimo') args.push('-c', 'web_search="disabled"');
    args.push('--model', options.model);
  }

  const agentContext = buildAgentContext(options.folder);
  const effectivePrompt = agentContext
    ? `${CODEX_SYSTEM_PREFIX}${agentContext}\n\n=== User Request ===\n\n${prompt}`
    : CODEX_SYSTEM_PREFIX + prompt;

  if (options.threadId) {
    args.push('resume', options.threadId, effectivePrompt);
  } else {
    args.push(effectivePrompt);
  }

  return args;
}
