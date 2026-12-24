// Documentation traceability integrity only, NOT a semantic coverage proof.
// Verifies the bridges that are actually documented: the F001-F538 catalogue
// in Systems.md has no gaps, every F/M/J/support code cited in
// Traceability.md resolves to a real definition, and the seller mapping
// table covers exactly the S criteria defined in docs/journeys/.
// Per-criterion M<->F coverage stays an open inventory point (SYS-01-D02 in
// Systems.md); this check does not invent those assignments.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const systems = read('docs/architecture/Systems.md');
const traceability = read('docs/Traceability.md');

function expandRange(a, bText) {
  let b = Number(bText);
  if (bText.length === 2) b = Math.floor(a / 100) * 100 + b;
  if (b < a) b += 100;
  return [a, b];
}

// 1. The Systems.md catalogue is exactly F001-F538. F539 may only appear in
//    the explicit negation "لا F539" (there is no such function).
const catalogue = new Set([...systems.matchAll(/\bF(\d{3})\b/g)].map((m) => Number(m[1])));
for (let n = 1; n <= 538; n++) assert(catalogue.has(n), `Systems.md is missing F${String(n).padStart(3, '0')}`);
for (const n of catalogue) assert(n <= 539, `Systems.md cites unknown F${n}`);
if (catalogue.has(539)) assert(systems.includes('لا F539'), 'F539 must only appear as an explicit non-existence');

// 2. Every F cited in Traceability.md (including ranges) is in the catalogue.
for (const [, id] of traceability.matchAll(/\bF(\d{3})\b/g)) {
  assert(Number(id) >= 1 && Number(id) <= 538, `Traceability.md cites unknown F${id}`);
}
for (const match of traceability.matchAll(/F(\d{3})[–-]F?(\d{2,3})\b/g)) {
  const [a, b] = expandRange(Number(match[1]), match[2]);
  for (let n = a; n <= b; n++) assert(n >= 1 && n <= 538, `Traceability.md range ${match[0]} leaves the catalogue at F${n}`);
}

// 3. Journey identifier sets that Traceability.md is allowed to cite.
const maryamIds = new Set([...read('docs/journeys/Maryam.md').matchAll(/^\|M(\d\d)\|/gm)].map((m) => Number(m[1])));
const gapIds = new Set([...read('docs/journeys/Gaps.md').matchAll(/^\|J(\d\d)\|/gm)].map((m) => Number(m[1])));
assert.deepEqual([...maryamIds].sort((a, b) => a - b), Array.from({ length: 88 }, (_, i) => i + 1), 'Maryam criteria must be M01-M88');
assert.deepEqual([...gapIds].sort((a, b) => a - b), Array.from({ length: 42 }, (_, i) => i + 1), 'Gap topics must be J01-J42');
for (const [, id] of traceability.matchAll(/\bM(\d\d)\b/g)) assert(maryamIds.has(Number(id)), `Traceability.md cites unknown M${id}`);
for (const [, id] of traceability.matchAll(/\bJ(\d\d)\b/g)) assert(gapIds.has(Number(id)), `Traceability.md cites unknown J${id}`);

// 4. Support codes: every code cited anywhere in Traceability.md must exist
//    in Systems.md; codes in the seller mapping table must be row-defined
//    supports there (CLI/SEL/WH/TR/HQ/IT definitions), not just mentioned.
const supportDefs = new Set([...systems.matchAll(/^\|\s*((?:CLI|SEL|WH|TR|HQ|IT)\d[\dA-Z-]*)\s*\|/gm)].map((m) => m[1]));
const supportCode = /\b(?:CLI|SEL|WH|TR|HQ|IT)\d{2}\b/g;
for (const [code] of traceability.matchAll(supportCode)) {
  assert(systems.includes(code), `Traceability.md cites support ${code} that Systems.md does not define`);
}

// 5. The seller mapping table in Traceability.md covers exactly the S
//    criteria defined in docs/journeys/ — no journey criterion unmapped,
//    no mapped criterion that does not exist.
const journeyS = new Set();
for (const file of readdirSync('docs/journeys', { recursive: true }).filter((f) => f.endsWith('.md'))) {
  for (const [, id] of read(`docs/journeys/${file}`).matchAll(/^\|\s*S(\d+)\s*\|/gm)) journeyS.add(Number(id));
}
const regionStart = traceability.indexOf('## SYS-02 · مراجعة عكسية');
const regionEnd = traceability.indexOf('**[SYS-03-D01]', regionStart);
assert(regionStart >= 0 && regionEnd > regionStart, 'Seller mapping table region not found in Traceability.md');
const sellerRegion = traceability.slice(regionStart, regionEnd);
const mappedS = new Set();
for (const match of sellerRegion.matchAll(/\[S(\d{1,3})(?:[–-]S?(\d{1,3}))?\]/g)) {
  const a = Number(match[1]);
  if (!match[2]) mappedS.add(a);
  else {
    const [lo, hi] = expandRange(a, match[2]);
    for (let n = lo; n <= hi; n++) mappedS.add(n);
  }
}
assert.deepEqual([...mappedS].sort((a, b) => a - b), [...journeyS].sort((a, b) => a - b),
  'Seller mapping table must cover exactly the journey S criteria');
for (const [code] of sellerRegion.matchAll(supportCode)) {
  assert(supportDefs.has(code), `Seller table cites support ${code} with no definition row in Systems.md`);
}

console.log(`Traceability references OK: catalogue F001-F538, ${mappedS.size} seller criteria mapped, all cited F/M/J/support codes resolve.`);
