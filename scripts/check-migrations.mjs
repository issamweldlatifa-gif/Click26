// Migration hygiene guard: layout, ordering, ownership and cross-schema leaks.
//
// Migrations are the one place where a typo reaches a real database, so the rules
// that hold by convention are checked here instead of by memory:
//   1. every directory holds NNN_name.sql files, versions unique and sequential;
//   2. the runner manifest (migrations.mjs) lists exactly those files, in order —
//      an added SQL file that nobody registered would otherwise never run;
//   3. a migration only touches the schema its owner owns (no cross-schema reads,
//      writes or grants), which is what keeps one boundary per module;
//   4. every directory is reachable from a `migrate:` script in package.json, so
//      no migration set is orphaned.
// Read-only; no dependencies.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const KNOWN_SCHEMAS = ['catalog', 'commerce', 'fin_ledger', 'identity', 'audit'];

// Directory -> the schema its migrations are allowed to touch.
const OWNERS = [
  { dir: 'apps/api/src/modules/catalog/migrations', manifest: 'apps/api/src/modules/catalog/migrations.mjs', schema: 'catalog' },
  { dir: 'apps/api/src/modules/identity/migrations', manifest: 'apps/api/src/modules/identity/migrations.mjs', schema: 'identity' },
  { dir: 'apps/api/src/modules/audit/migrations', manifest: 'apps/api/src/modules/audit/migrations.mjs', schema: 'audit' },
  { dir: 'services/commerce-orders/migrations', manifest: 'services/commerce-orders/src/migrations.mjs', schema: 'commerce' },
  { dir: 'services/fin-ledger/migrations', manifest: 'services/fin-ledger/src/migrations.mjs', schema: 'fin_ledger' },
];

const problems = [];
const fail = (message) => problems.push(message);

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const migrateScripts = Object.entries(pkg.scripts).filter(([name]) => name.startsWith('migrate:'));

for (const { dir, manifest, schema } of OWNERS) {
  if (!existsSync(dir)) {
    fail(`${dir}: declared migration directory is missing`);
    continue;
  }
  const files = readdirSync(dir).filter((name) => name.endsWith('.sql')).sort();
  if (!files.length) fail(`${dir}: holds no migrations`);

  // 1. Naming and sequential versions.
  let expected = 1;
  for (const name of files) {
    const match = /^(\d{3})_([a-z0-9_]+)\.sql$/.exec(name);
    if (!match) {
      fail(`${dir}/${name}: expected NNN_lower_snake_name.sql`);
      continue;
    }
    const version = Number(match[1]);
    if (version !== expected) fail(`${dir}/${name}: version ${match[1]} does not follow ${String(expected).padStart(3, '0')}`);
    expected = version + 1;
  }

  // 2. The runner manifest must list exactly these files, in this order.
  if (!existsSync(manifest)) {
    fail(`${manifest}: runner manifest is missing`);
  } else {
    const source = readFileSync(manifest, 'utf8');
    const registered = [...source.matchAll(/version:\s*'(\d{3})'[\s\S]{0,120}?migrations\/(\d{3}_[a-z0-9_]+\.sql)/g)].map((m) => m[2]);
    if (registered.length !== files.length || registered.some((name, i) => name !== files[i])) {
      fail(`${manifest}: registers [${registered.join(', ')}] but the directory holds [${files.join(', ')}]`);
    }
  }

  // 3. Schema ownership: every qualified identifier must name this schema.
  for (const name of files) {
    const sql = readFileSync(join(dir, name), 'utf8');
    const referenced = new Set();
    for (const match of sql.matchAll(/\b([a-z_]+)\.([a-z_]+)\b/g)) referenced.add(match[1]);
    for (const other of referenced) {
      if (!KNOWN_SCHEMAS.includes(other)) continue;
      if (other !== schema) fail(`${dir}/${name}: touches schema "${other}" but owns "${schema}"`);
    }
    if (/CREATE\s+SCHEMA\s+(?!IF\s+NOT\s+EXISTS\s+$)/i.test(sql)) {
      fail(`${dir}/${name}: must not create schemas; the runner creates its own`);
    }
  }

  // 4. Reachability from a migrate: script.
  const reachable = migrateScripts.some(([, command]) => command.includes(`${manifest}`) || command.includes(dir.replace('/migrations', '')));
  if (!reachable) fail(`${dir}: no migrate: script in package.json runs it`);
}

if (problems.length) {
  console.error(`Migration check failed with ${problems.length} problem(s):`);
  for (const problem of problems) console.error(` - ${problem}`);
  process.exit(1);
}

const total = OWNERS.reduce((sum, { dir }) => sum + readdirSync(dir).filter((n) => n.endsWith('.sql')).length, 0);
console.log(`Migration check passed: ${OWNERS.length} migration sets, ${total} files, one schema per owner, all registered and reachable.`);
