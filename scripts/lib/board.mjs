// Vercel Board replies. In --dry-run nothing is posted; the message is printed instead.
import { spawnSync } from 'node:child_process';

export function boardReply(taskId, message, { dryRun }) {
  if (dryRun) {
    console.log(`  [board dry-run] vercel board reply ${taskId} "${message}"`);
    return { posted: false };
  }
  const r = spawnSync('vercel', ['board', 'reply', taskId, message], { encoding: 'utf8' });
  if (r.status !== 0) {
    console.warn(`  [board] reply failed (${r.status}): ${(r.stderr || r.error?.message || '').trim().slice(0, 200)}`);
    return { posted: false, error: (r.stderr || '').trim().slice(0, 200) };
  }
  console.log(`  [board] posted: ${message}`);
  return { posted: true };
}
