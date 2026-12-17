// Documentation integrity only, NOT a test of payments or a production readiness gate.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rows = (file, prefix, width, minimum) => {
  const text = readFileSync(`docs/journeys/${file}.md`, 'utf8');
  const lines = text.split('\n').filter(line => line.startsWith(`|${prefix}`));
  const map = new Map();
  for (const line of lines) {
    const fields = line.slice(1, -1).split('|').map(x => x.trim());
    const id = fields[0];
    assert(line.endsWith('|') && fields.length === width && fields.every(Boolean), line);
    assert(new RegExp(`^${prefix}[0-9]{2,}$`).test(id) && !map.has(id), id);
    map.set(id, fields);
  }
  for (let i=1; i<=minimum; i++) {
    const key=prefix+String(i).padStart(2,'0');
    assert(map.has(key), `Missing baseline ${key}`);
  }
  return map;
};
const gaps=rows('Gaps','J',3,35);
const requirements=rows('Maryam','M',7,72);
const referenced=new Set();
for (const [id, [,gap]] of requirements) {
  assert(gaps.has(gap), `${id}: unknown ${gap}`);
  referenced.add(gap);
}
for (const key of gaps.keys()) assert(referenced.has(key), `Unmapped ${key}`);
console.log(`Journey references OK: ${requirements.size} criteria / ${gaps.size} topics`);
