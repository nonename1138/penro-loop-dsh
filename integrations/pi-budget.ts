/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
// Adapted from the upstream Pi 1.2.1 reserve precedence. Missing settings keep
// the personal edition's established 16,000-token fallback, including paper runs.
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

type Bag = Record<string, unknown>;
const record = (v: unknown): Bag | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Bag : undefined;
const count = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
const LIMIT = 64 * 1024;

export function piAgentDirectory(explicit?: string, env = process.env.PI_CODING_AGENT_DIR) {
  const value = explicit?.trim() || env?.trim();
  if (!value) return join(homedir(), '.pi', 'agent');
  if (value === '~') return homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) return join(homedir(), value.slice(2));
  return value;
}

function readCompaction(file: string): Bag | undefined {
  // Do not block on pipes/devices, follow a file symlink, or read an unbounded
  // settings file. These preferences are optional, never a reason to lose a turn.
  let fd: number | undefined;
  try {
    const meta = lstatSync(file);
    if (!meta.isFile() || meta.size > LIMIT) return;
    fd = openSync(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0));
    const actual = fstatSync(fd);
    if (!actual.isFile() || actual.size > LIMIT) return;
    const bytes = Buffer.alloc(Math.min(actual.size + 1, LIMIT + 1));
    let offset = 0;
    while (offset < bytes.length) {
      const n = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (n === 0) break;
      offset += n;
    }
    if (offset !== actual.size) return;
    return record(record(JSON.parse(bytes.toString('utf8', 0, offset)))?.compaction);
  } catch { return; }
  finally { if (fd !== undefined) closeSync(fd); }
}

type Model = { id?: string; provider?: string };
export function createPiBudgetResolver(agentDir: string) {
  let lastCwd: string | undefined, files: (Bag | undefined)[] | undefined;
  return {
    reload() { files = undefined; },
    usable(window: number, options: { usableWindow?: number; reserveTokens?: number }, pi: { getSettings?: () => unknown }, cwd?: string, model?: Model) {
      if (options.usableWindow !== undefined) return options.usableWindow;
      if (!Number.isSafeInteger(window) || window < 1) throw Error('Invalid Pi context window');
      if (options.reserveTokens !== undefined) {
        const explicit = count(options.reserveTokens);
        if (explicit === undefined) throw Error('Invalid Pi reserveTokens');
        return Math.max(1, window - explicit);
      }
      const fallback = window - Math.min(16000, Math.floor(window / 2));
      let host: Bag | undefined;
      try { host = record(record(pi.getSettings?.())?.compaction); } catch { /* older host */ }
      let sources: (Bag | undefined)[];
      if (host) sources = [host];
      else {
        if (!files || lastCwd !== cwd) {
          files = [readCompaction(join(agentDir, 'settings.json')), cwd ? readCompaction(join(cwd, '.pi', 'settings.json')) : undefined];
          lastCwd = cwd;
        }
        sources = files;
      }
      let enabled = true, generic: number | undefined, perModel: number | undefined;
      const key = model?.provider && model.id ? model.provider + '/' + model.id : undefined;
      for (const obj of sources) {
        if (!obj) continue;
        if (typeof obj.enabled === 'boolean') enabled = obj.enabled;
        generic = count(obj.reserveTokens) ?? generic;
        const overrides = record(obj.modelOverrides);
        if (key && overrides && Object.hasOwn(overrides, key))
          perModel = count(record(overrides[key])?.reserveTokens) ?? perModel;
      }
      const reserve = perModel ?? generic;
      if (!enabled || reserve === undefined) return fallback;
      return Math.max(Math.max(1, Math.min(1024, Math.floor(window / 2))), window - reserve);
    },
  };
}
