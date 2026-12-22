// The PostgreSQL path is a separate experiment. Nothing that can run as a product
// may compose it until that connection is reviewed and authorised (HOLD).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const SANDBOX = new Set(['services/commerce-orders/src/postgres-store.mjs', 'services/commerce-orders/src/synthetic-fin-inbox.mjs', 'services/commerce-orders/src/decision-https.mjs',
  'services/fin-ledger/src/postgres-store.mjs', 'services/fin-ledger/src/terminal-outbox.mjs', 'services/fin-ledger/src/commerce-decision-client.mjs', 'services/fin-ledger/src/synthetic-payment-flow.mjs'].map(path => join(root, path)));
const SKIP = new Set(['node_modules', 'dist', '.next', '.turbo', 'test']);
const sources = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap(entry => SKIP.has(entry.name) ? [] : entry.isDirectory() ? sources(join(dir, entry.name)) :
  /\.(m|c)?[jt]sx?$/.test(entry.name) ? [join(dir, entry.name)] : []);

test('no application or Sprint 2 service composes the PostgreSQL payment sandbox', () => {
  const files = ['apps', 'packages', 'services'].flatMap(dir => sources(join(root, dir))).filter(file => !SANDBOX.has(file));
  assert.ok(files.some(file => file.endsWith('services/commerce-orders/src/service.mjs')) && files.some(file => file.includes('/apps/')));
  for (const file of files) for (const [, specifier] of readFileSync(file, 'utf8').matchAll(/(?:from\s*|import\s*\(?\s*|require\(\s*)['"]([^'"]+)['"]/g)) {
    if (specifier.startsWith('.')) assert.equal(SANDBOX.has(resolve(dirname(file), specifier)), false, `${file} imports ${specifier}`);
    else assert.equal([...SANDBOX].some(path => specifier.endsWith(`/${basename(path)}`)), false, `${file} imports ${specifier}`);
  }
});
