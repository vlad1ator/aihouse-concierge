#!/usr/bin/env node
// Usage: node scripts/run.mjs <TASK_ID> "<request>" [--answer "<text>"] [--dry-run]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DROIDS = join(ROOT, '.factory', 'droids');
const DROID_BIN = process.env.DROID_BIN || 'droid';
const DROID_MODEL = process.env.DROID_MODEL || 'custom:vercel-ai-gateway-account/claude-sonnet-5-5';

function parseArgs(argv) {
  const out = { dryRun: false, answer: null, positional: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dry-run') out.dryRun = true;
    else if (argv[i] === '--answer') out.answer = argv[++i] ?? '';
    else out.positional.push(argv[i]);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const [taskId, requestArg] = args.positional;
if (!taskId) {
  console.error('Usage: node scripts/run.mjs <TASK_ID> "<request>" [--answer "<text>"] [--dry-run]');
  process.exit(2);
}

const resultsDir = join(ROOT, 'results');
const resultPath = join(resultsDir, `${taskId}.json`);
mkdirSync(resultsDir, { recursive: true });
const previous = existsSync(resultPath) ? JSON.parse(readFileSync(resultPath, 'utf8')) : null;
const request = requestArg || previous?.request;
if (!request) {
  console.error('No request given and no saved result to resume.');
  process.exit(2);
}

const data = {
  residents: JSON.parse(readFileSync(join(ROOT, 'data', 'residents.json'), 'utf8')),
  houses: JSON.parse(readFileSync(join(ROOT, 'data', 'houses.json'), 'utf8')),
  visitors: JSON.parse(readFileSync(join(ROOT, 'data', 'visitors.json'), 'utf8')),
};

const record = {
  task_id: taskId,
  request,
  answer: args.answer ?? previous?.answer ?? null,
  dry_run: args.dryRun,
  steps: [],
  status: 'running',
  updated_at: null,
};

function save() {
  record.updated_at = new Date().toISOString();
  writeFileSync(resultPath, JSON.stringify(record, null, 2) + '\n');
}

function reply(text) {
  if (args.dryRun) {
    console.log(`[dry-run] vercel board reply ${taskId} "${text}"`);
    return;
  }
  execFileSync('vercel', ['board', 'reply', taskId, text], { stdio: 'inherit' });
}

function droidBody(name) {
  // Strip YAML frontmatter; the body is the droid's instructions.
  return readFileSync(join(DROIDS, `${name}.md`), 'utf8').replace(/^---[\s\S]*?\n---\n/, '');
}

function extractJson(text) {
  const t = String(text).trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try { return JSON.parse(t); } catch {}
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
  throw new Error('no JSON object in output');
}

// Read-only droid exec (no --auto flag). Model comes from DROID_MODEL, which should be an AI Gateway model id.
function callDroid(name, payload) {
  const prompt = `${droidBody(name)}\n\nINPUT (JSON):\n${JSON.stringify(payload)}\n\nReturn only the JSON object.`;
  const cli = ['exec', '-o', 'json', '--only-tools', 'Read,Grep,Glob,LS', '--cwd', ROOT];
  cli.push('-m', DROID_MODEL);
  cli.push(prompt);
  let raw;
  try {
    raw = execFileSync(DROID_BIN, cli, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    raw = err.stdout || '';
    if (!raw) throw new Error(`droid exec failed: ${err.stderr || err.message}`);
  }
  let envelope;
  try { envelope = JSON.parse(raw); } catch { throw new Error(`droid exec returned non-JSON: ${raw.slice(0, 300)}`); }
  if (envelope.is_error) throw new Error(`droid exec error (${envelope.error_code || 'unknown'}): ${String(envelope.result).slice(0, 300)}`);
  return extractJson(envelope.result);
}

function step(agent, input, fn) {
  const entry = { agent, input, output: null, error: null, at: new Date().toISOString() };
  record.steps.push(entry);
  try {
    entry.output = fn();
    save();
    return entry.output;
  } catch (err) {
    entry.error = err.message;
    record.status = 'error';
    save();
    reply(`${agent} failed: ${err.message}`);
    console.log(JSON.stringify(record, null, 2));
    process.exit(1);
  }
}

const type = /\b(house|stay|staying|visit|visiting)\b/i.test(request) && !/\bintro|review|someone who\b/i.test(request) ? 'house_fit' : 'intro';
reply(`Concierge picked up ${type} request.`);

const matcherInput = { type, request, answer: record.answer, ...data };
const match = step('matcher', { type, request, answer: record.answer }, () => callDroid('matcher', matcherInput));

if (match.question) {
  reply(`Question: ${match.question}`);
  record.status = 'needs_answer';
  save();
  console.log(JSON.stringify(record, null, 2));
  process.exit(0);
}

if (type === 'intro') {
  const candidates = match.candidates || [];
  reply(`Matcher: ${candidates.map((c) => c.id).join(', ') || 'no candidates'}.`);
  for (const c of candidates) {
    const resident = data.residents.find((r) => r.id === c.id);
    if (!resident) { step(`resident:${c.id}`, c, () => { throw new Error(`unknown resident ${c.id}`); }); }
    const out = step(`resident:${c.id}`, { id: c.id }, () => callDroid('resident', { resident, request, proposal: c }));
    reply(`${resident.name}: ${out.decision}${out.slot ? ` (${out.slot})` : ''}. ${out.reason}`);
  }
} else {
  const ranking = match.ranking || [];
  reply(`Matcher ranking: ${ranking.map((h) => h.house).join(' > ')}.`);
  for (const h of ranking.slice(0, 2)) {
    const card = data.houses.find((x) => x.house === h.house);
    if (!card) { step(`house:${h.house}`, h, () => { throw new Error(`unknown house ${h.house}`); }); }
    const out = step(`house:${h.house}`, { house: h.house }, () => callDroid('house', { card, request, answer: record.answer }));
    reply(`${h.house}: ${out.decision}${out.dates ? ` ${out.dates.from} to ${out.dates.to}` : ''}. ${out.reason}`);
  }
}

const verdict = step('checker', {}, () => callDroid('checker', { request, answer: record.answer, ...data, steps: record.steps.map(({ agent, output }) => ({ agent, output })) }));
const failed = (verdict.checks || []).filter((c) => !c.ok).length;
reply(`Checker: ${verdict.result} (${(verdict.checks || []).length - failed}/${(verdict.checks || []).length} checks ok). Awaiting house manager approval.`);
record.status = 'awaiting_approval';
save();
console.log(JSON.stringify(record, null, 2));
