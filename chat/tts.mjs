import { createReadStream, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'fs';
import { spawn } from 'child_process';
import { createHash, randomBytes } from 'crypto';
import { homedir } from 'os';
import { basename, dirname, join } from 'path';

const TTS_ROOT = process.env.REMOTELAB_TTS_DIR
  || join(homedir(), '.local', 'share', 'remotelab-tts');
const CACHE_DIR = process.env.REMOTELAB_TTS_CACHE_DIR
  || join(TTS_ROOT, 'cache');
const EDGE_TTS_BIN = process.env.REMOTELAB_EDGE_TTS_BIN
  || join(TTS_ROOT, 'edge-tts-venv', 'bin', 'edge-tts');
const EDGE_VOICE = process.env.REMOTELAB_EDGE_TTS_VOICE || 'zh-CN-XiaoxiaoNeural';
const PIPER_BIN = process.env.REMOTELAB_PIPER_BIN
  || join(homedir(), '.local', 'opt', 'piper', 'piper', 'piper');
const PIPER_MODEL = process.env.REMOTELAB_PIPER_MODEL
  || join(TTS_ROOT, 'piper', 'voices', 'zh_CN-huayan-medium.onnx');

const MAX_TEXT_CHARS = parseInt(process.env.REMOTELAB_TTS_MAX_CHARS || '700', 10);
const COMMAND_TIMEOUT_MS = parseInt(process.env.REMOTELAB_TTS_TIMEOUT_MS || '45000', 10);

function ensureCacheDir() {
  mkdirSync(CACHE_DIR, { recursive: true });
}

function isExecutable(path) {
  try {
    return existsSync(path) && statSync(path).isFile();
  } catch {
    return false;
  }
}

function providerConfig() {
  if (isExecutable(PIPER_BIN) && existsSync(PIPER_MODEL)) {
    return {
      provider: 'local-piper',
      format: 'wav',
      contentType: 'audio/wav',
      command: PIPER_BIN,
      voice: basename(PIPER_MODEL),
    };
  }
  if (isExecutable(EDGE_TTS_BIN)) {
    return {
      provider: 'edge-tts',
      format: 'mp3',
      contentType: 'audio/mpeg',
      command: EDGE_TTS_BIN,
      voice: EDGE_VOICE,
    };
  }
  return null;
}

function cachePath(provider, text, voice, format) {
  const key = createHash('sha256')
    .update(JSON.stringify({ provider, text, voice, format }))
    .digest('hex');
  return join(CACHE_DIR, `${key}.${format}`);
}

function runCommand(command, args, { input = null, env = {}, timeoutMs = COMMAND_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ['pipe', 'ignore', 'pipe'],
      env: { ...process.env, ...env },
    });
    let stderr = '';
    let finished = false;
    const timer = setTimeout(() => {
      if (finished) return;
      child.kill('SIGTERM');
      reject(new Error(`TTS command timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    child.on('error', (err) => {
      finished = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      finished = true;
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `TTS command exited with code ${code}`));
    });

    if (input !== null) child.stdin.end(input);
    else child.stdin.end();
  });
}

async function generateWithPiper(config, text, outputPath) {
  const tmpPath = `${outputPath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  const env = {
    LD_LIBRARY_PATH: [dirname(PIPER_BIN), process.env.LD_LIBRARY_PATH].filter(Boolean).join(':'),
  };
  const args = [
    '--model', PIPER_MODEL,
    '--output_file', tmpPath,
  ];
  try {
    await runCommand(config.command, args, { input: text, env });
    renameSync(tmpPath, outputPath);
  } catch (err) {
    try { unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

async function generateWithEdgeTts(config, text, outputPath) {
  const tmpPath = `${outputPath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  const args = [
    '--voice', config.voice,
    '--text', text,
    '--write-media', tmpPath,
  ];
  try {
    await runCommand(config.command, args);
    renameSync(tmpPath, outputPath);
  } catch (err) {
    try { unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

export function getTtsStatus() {
  const config = providerConfig();
  return {
    enabled: !!config,
    provider: config?.provider || null,
    voice: config?.voice || null,
    cacheDir: CACHE_DIR,
    engines: {
      edgeTts: {
        available: isExecutable(EDGE_TTS_BIN),
        command: EDGE_TTS_BIN,
        voice: EDGE_VOICE,
      },
      piper: {
        available: isExecutable(PIPER_BIN) && existsSync(PIPER_MODEL),
        command: PIPER_BIN,
        model: PIPER_MODEL,
      },
    },
  };
}

export async function synthesizeSpeech(text) {
  const normalizedText = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalizedText) {
    throw Object.assign(new Error('text is required'), { statusCode: 400 });
  }
  if (normalizedText.length > MAX_TEXT_CHARS) {
    throw Object.assign(new Error(`text is too long; max ${MAX_TEXT_CHARS} characters`), { statusCode: 413 });
  }

  const config = providerConfig();
  if (!config) {
    throw Object.assign(new Error('No local TTS engine is configured'), { statusCode: 503 });
  }

  ensureCacheDir();
  const outPath = cachePath(config.provider, normalizedText, config.voice, config.format);
  if (!existsSync(outPath)) {
    if (config.provider === 'local-piper') {
      await generateWithPiper(config, normalizedText, outPath);
    } else {
      await generateWithEdgeTts(config, normalizedText, outPath);
    }
  }

  return {
    path: outPath,
    provider: config.provider,
    voice: config.voice,
    contentType: config.contentType,
    size: statSync(outPath).size,
    stream: createReadStream(outPath),
  };
}
