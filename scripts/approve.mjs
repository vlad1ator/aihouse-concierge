#!/usr/bin/env node
// Usage: node scripts/approve.mjs <TASK_ID> [--dry-run]
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry-run');
const taskId = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!taskId) { console.error('Usage: node scripts/approve.mjs <TASK_ID> [--dry-run]'); process.exit(2); }

const path = join(ROOT, 'results', `${taskId}.json`);
const record = JSON.parse(readFileSync(path, 'utf8'));
if (record.status !== 'awaiting_approval') {
  console.error(`Task ${taskId} is "${record.status}", not awaiting_approval.`);
  process.exit(1);
}
const checker = record.steps.find((s) => s.agent === 'checker')?.output;
const accepted = record.steps
  .filter((s) => s.output && s.output.decision === 'accept')
  .map((s) => s.agent.split(':')[1]);
const summary = `Approved: ${accepted.join(', ') || 'no accepted parties'}; checker ${checker?.result ?? 'n/a'}`;
const siteUrl = process.env.SITE_URL || '<SITE_URL>';
const cmd = ['board', 'tasks', 'complete', taskId, `${summary}. Verified at ${siteUrl}`];

record.status = 'approved';
record.approved_at = new Date().toISOString();
writeFileSync(path, JSON.stringify(record, null, 2) + '\n');
if (dryRun) console.log(`[dry-run] vercel ${cmd.map((c) => JSON.stringify(c)).join(' ')}`);
else execFileSync('vercel', cmd, { stdio: 'inherit' });
