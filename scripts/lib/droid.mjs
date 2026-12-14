// Runs one custom droid via `droid exec` (read-only: no --auto flag), or the stub.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './data.mjs';
import { stubDroid } from './stub.mjs';

const DROID_BIN = process.env.DROID_BIN || 'droid';

export function droidAvailable() {
  const r = spawnSync(DROID_BIN, ['--version'], { encoding: 'utf8' });
  return r.status === 0;
}

/** Body of .factory/droids/<name>.md without its frontmatter. */
function droidPrompt(name) {
  const md = readFileSync(join(ROOT, '.factory', 'droids', `${name}.md`), 'utf8');
  return md.replace(/^---[\s\S]*?\n---\n/, '').trim();
}

/** Pull the one JSON object out of a model reply (tolerates code fences or stray prose). */
export function parseJsonReply(text) {
  const s = String(text).replace(/```(?:json)?/g, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error(`no JSON object in reply: ${s.slice(0, 200)}`);
  return JSON.parse(s.slice(a, b + 1));
}

/**
 * @returns {{engine:'droid'|'stub', output:object, raw?:string}}
 * Throws with a readable message if the droid fails or its output does not parse.
 */
export function runDroid(name, input, { stub }) {
  if (stub) return { engine: 'stub', output: stubDroid(name, input) };

  const dir = mkdtempSync(join(tmpdir(), 'concierge-'));
  try {
    const sys = join(dir, 'system.md');
    const prompt = join(dir, 'prompt.md');
    writeFileSync(sys, droidPrompt(name));
    writeFileSync(prompt, `Input:\n${JSON.stringify(input, null, 2)}\n\nReturn ONE JSON object only.`);
    const args = ['exec', '--append-system-prompt-file', sys, '-f', prompt, '--cwd', ROOT];
    if (process.env.DROID_MODEL) args.push('--model', process.env.DROID_MODEL);
    const r = spawnSync(DROID_BIN, args, { encoding: 'utf8', timeout: 240_000, maxBuffer: 16 * 1024 * 1024 });
    if (r.error) throw new Error(`${name}: droid exec failed: ${r.error.message}`);
    if (r.status !== 0) throw new Error(`${name}: droid exec exited ${r.status}: ${(r.stderr || '').trim().slice(0, 300)}`);
    try {
      return { engine: 'droid', output: parseJsonReply(r.stdout), raw: r.stdout };
    } catch (e) {
      throw new Error(`${name}: output did not parse as JSON (${e.message})`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
