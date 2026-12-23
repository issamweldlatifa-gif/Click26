// Checks the documentation base: local links, unique IDs, and that PLAN only
// refers to functions, gaps, decisions and risks that exist.
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

const read = (path) => readFileSync(path, 'utf8');
const list = (...args) => execFileSync('git', ['ls-files', ...args, '--', '*.md'], { encoding: 'utf8' })
  .split('\n').filter((path) => path && existsSync(path) && !path.startsWith('docs/reference/'));
const files = [...new Set([...list(), ...list('--others', '--exclude-standard')])];

const broken = [];
let links = 0;
for (const file of files) {
  const text = read(file).replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  for (const [, target] of text.matchAll(/\]\(<?([^)\s>]+)>?\)/g)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    links += 1;
    const path = decodeURIComponent(target.split('#')[0]);
    if (path && !existsSync(join(dirname(file), path))) broken.push(`${file} -> ${target}`);
  }
}
assert.deepEqual(broken, [], 'broken local links');

const plan = read('docs/PLAN.md');
const status = read('docs/STATUS.md');
const decisions = read('docs/DECISIONS.md');
const security = read('docs/SECURITY.md');
const rowIds = (text, pattern) => {
  const ids = [...text.matchAll(pattern)].map((match) => match[1]);
  assert.ok(ids.length > 0, `no rows for ${pattern}`);
  assert.equal(new Set(ids).size, ids.length, `duplicate ID for ${pattern}`);
  return new Set(ids);
};
const tasks = rowIds(plan, /^\|(E\d-\d\d|B-\d\d)\|/gm);
const open = rowIds(decisions, /^\|(O-\d\d)\|/gm);
const risks = rowIds(security, /^\|(SEC-\d\d)\|/gm);
const gaps = rowIds(read('docs/journeys/Gaps.md'), /^\|(J\d\d)\|/gm);
const functions = new Set(read('docs/architecture/Systems.md').match(/\bF\d{3}\b/g));

const base = [plan, status, decisions, security, read('docs/START.md')].join('\n');
for (const [pattern, known] of [
  [/\bE\d-\d\d\b/g, tasks], [/\bO-\d\d\b/g, open], [/\bSEC-\d\d\b/g, risks],
  [/\bJ\d\d\b/g, gaps], [/\bF\d{3}\b/g, functions],
]) {
  const unknown = [...new Set(base.match(pattern))].filter((id) => !known.has(id));
  assert.deepEqual(unknown, [], `unknown IDs for ${pattern}`);
}
// Every open risk must be scheduled in the plan.
const unplanned = [...risks].filter((id) => !plan.includes(id));
assert.deepEqual(unplanned, [], 'risks missing from PLAN');

console.log(`Docs check passed: ${files.length} files, ${links} local links, ${tasks.size} tasks, ${open.size} open decisions, ${risks.size} risks.`);
