import { existsSync, mkdirSync, statSync } from 'fs';
import { homedir } from 'os';
import { isAbsolute, join, relative, resolve } from 'path';
import { getChatSettings } from '../lib/runtime-settings.mjs';

function expandHome(path) {
  return path === '~' || path.startsWith('~/') ? join(homedir(), path.slice(1)) : path;
}

export function getProjectRoot() {
  const configured = String(getChatSettings().projectRoot || '').trim();
  return resolve(expandHome(configured || homedir()));
}

/**
 * Resolve the folder typed when creating a session.
 * - Absolute or ~ paths must already exist.
 * - Anything else is a project name under the project root and is created when missing.
 * Returns { folder, created } or { error }.
 */
export function resolveSessionFolder(input) {
  const raw = String(input || '').trim();
  if (!raw) return { error: 'folder is required' };

  if (isAbsolute(raw) || raw === '~' || raw.startsWith('~/')) {
    const folder = resolve(expandHome(raw));
    if (!existsSync(folder) || !statSync(folder).isDirectory()) {
      return { error: `Folder does not exist: ${folder}` };
    }
    return { folder, created: false };
  }

  const root = getProjectRoot();
  const folder = resolve(root, raw);
  const rel = relative(root, folder);
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || raw.split(/[\\/]/).includes('..')) {
    return { error: `Project name must stay inside the project root (${root})` };
  }
  if (existsSync(folder)) {
    if (!statSync(folder).isDirectory()) return { error: `Not a folder: ${folder}` };
    return { folder, created: false };
  }
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    return { error: `Project root does not exist: ${root}` };
  }
  mkdirSync(folder, { recursive: true });
  return { folder, created: true };
}
