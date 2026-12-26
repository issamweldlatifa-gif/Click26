// Import boundary guard (architecture baseline, ADR-005): packages are
// leaves, Core modules may only reach other modules through public
// contracts, FIN stays isolated, and no zone may reach sideways into apps,
// services, tests, or sibling packages. Read-only; no dependencies.
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';

const ROOT_DIRS = ['apps', 'services', 'packages', 'tests', 'scripts', 'docs/prototypes'];
const SKIP_DIRS = new Set(['node_modules', 'dist', '.next']);
const EXTENSIONS = ['.mjs', '.js', '.ts', '.tsx'];
const SHARED_PACKAGES = ['packages/pg-store', 'packages/api-contracts', 'packages/shared-utils'];
// Framework imports an app may use directly. `next/navigation` is here only so a
// server page can answer a real 404 (`notFound()`) instead of a 200 with a notice.
// `next/script` is here only for the Splash beforeInteractive gate, which must
// read localStorage before first paint (the framework-sanctioned mechanism).
// `next/headers` is here only so the root layout can render <html lang/dir>
// from the request cookie on the server (no client-side language flash).
// `next` (types), `next/link` and `next/image` are the Next.js surface a real
// storefront needs; anything reaching into `next/dist/**` stays refused.
const APP_BARE_ALLOWED = new Set([
  'reflect-metadata',
  'rxjs',
  'react',
  '@c26/checkout',
  'next',
  'next/link',
  'next/image',
  'next/navigation',
  'next/script',
  'next/headers',
]);
// Lint tooling may be imported by the storefront's own ESLint flat config
// only — never by application source. Scoped to that one file below.
const STOREFRONT_ESLINT_CONFIG = 'apps/storefront/eslint.config.mjs';
const ESLINT_TOOLING_ALLOWED = new Set([
  'eslint/config',
  'eslint-config-next/core-web-vitals',
  'eslint-config-next/typescript',
]);
const SIGNED_SNAPSHOT_FIXTURE = 'tests/signed-snapshot-price.mjs';

function collectFiles(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collectFiles(`${dir}/${entry.name}`, out);
    } else if (EXTENSIONS.some((ext) => entry.name.endsWith(ext))) {
      out.push(`${dir}/${entry.name}`);
    }
  }
}

const SPEC_PATTERNS = [
  /\bfrom\s*(['"])([^'"]+)\1/g,
  /\bimport\s*(['"])([^'"]+)\1/g,
  /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g,
  /\brequire\s*\(\s*(['"])([^'"]+)\1\s*\)/g,
];

function extractSpecifiers(content) {
  const found = [];
  for (const pattern of SPEC_PATTERNS) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(content)) !== null) {
      found.push({ index: match.index, specifier: match[2] });
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

function lineAt(content, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (content[i] === '\n') line++;
  return line;
}

function resolveTarget(file, specifier) {
  if (specifier.startsWith('/')) return posix.normalize(specifier.slice(1));
  return posix.normalize(posix.join(posix.dirname(file), specifier));
}

const within = (dir, target) => target === dir || target.startsWith(`${dir}/`);
const isSharedPackage = (target) => SHARED_PACKAGES.some((pkg) => within(pkg, target));
const isRelative = (specifier) =>
  specifier.startsWith('./') || specifier.startsWith('../') || specifier === '.' || specifier === '..';

// Returns a rule id when the specifier breaks a boundary, otherwise null.
function checkSpecifier(file, specifier) {
  const seg = file.split('/');
  const relative = isRelative(specifier) || specifier.startsWith('/');
  const target = relative ? resolveTarget(file, specifier) : specifier;
  const nodeBare = specifier.startsWith('node:');

  if (seg[0] === 'packages') {
    const pkg = `packages/${seg[1]}`;
    if (nodeBare) return null;
    if (!relative && specifier === 'pg') return seg[1] === 'pg-store' ? null : 'R1-pg-outside-pg-store';
    if (relative) return within(pkg, target) ? null : 'R1-package-leaf';
    return 'R1-bare-not-allowed';
  }

  if (seg[0] === 'services') {
    const svc = `services/${seg[1]}`;
    const isTest = seg[2] === 'test';
    if (nodeBare) return null;
    if (!relative && specifier === '@c26/pg-store') return null;
    if (relative) {
      if (within(svc, target) || isSharedPackage(target)) return null;
      if (isTest && target === SIGNED_SNAPSHOT_FIXTURE) return null;
      return isTest ? 'R3-service-test-boundary' : 'R2-service-boundary';
    }
    return isTest ? 'R3-bare-not-allowed' : 'R2-bare-not-allowed';
  }

  if (seg[0] === 'apps') {
    const app = `apps/${seg[1]}`;
    if (nodeBare) return null;
    if (relative) return within(app, target) ? null : 'R4-app-boundary';
    if (!relative && specifier === '@c26/pg-store' && seg[1] === 'api') return null;
    if (!relative && (specifier === '@simplewebauthn/server' || specifier === '@simplewebauthn/types') && seg[1] === 'api') return null;
    if (!relative && file === STOREFRONT_ESLINT_CONFIG && ESLINT_TOOLING_ALLOWED.has(specifier)) return null;
    const allowed = APP_BARE_ALLOWED.has(specifier) || specifier.startsWith('@nestjs/');
    return allowed ? null : 'R4-bare-not-allowed';
  }

  if (seg[0] === 'tests') {
    if (nodeBare) return null;
    if (!relative && specifier === 'pg') return seg[1] === 'postgres' ? null : 'R5-pg-outside-tests-postgres';
    if (!relative && specifier === '@c26/pg-store') return null;
    if (relative) {
      if (file === 'tests/postgres/identity-store.test.mjs' && within('apps/api/src/modules/identity', target)) return null;
      if (file === 'tests/postgres/audit-store.test.mjs' && within('apps/api/src/modules/audit', target)) return null;
      if (file === 'tests/postgres/catalog-store.test.mjs' && within('apps/api/src/modules/catalog', target)) return null;
      if (within('tests', target) || isSharedPackage(target) || within('services', target)) return null;
      return 'R5-test-boundary';
    }
    return 'R5-bare-not-allowed';
  }

  if (seg[0] === 'scripts') {
    if (nodeBare) return null;
    if (relative) return within('scripts', target) ? null : 'R6-scripts-boundary';
    return 'R6-bare-not-allowed';
  }

  if (seg[0] === 'docs') {
    const base = seg[2] ? `docs/prototypes/${seg[2]}` : 'docs/prototypes';
    if (nodeBare) return null;
    if (relative) return within(base, target) ? null : 'R7-prototype-boundary';
    return 'R7-bare-not-allowed';
  }

  return 'R0-unclassified-zone';
}

const files = [];
for (const root of ROOT_DIRS) collectFiles(root, files);
files.sort();

const violations = [];
for (const file of files) {
  const content = readFileSync(file, 'utf8');
  for (const { index, specifier } of extractSpecifiers(content)) {
    const rule = checkSpecifier(file, specifier);
    if (rule) {
      const target = isRelative(specifier) || specifier.startsWith('/')
        ? resolveTarget(file, specifier)
        : specifier;
      violations.push(`${file}:${lineAt(content, index)} "${specifier}" -> ${target} [${rule}]`);
    }
  }
}

if (violations.length > 0) {
  console.error(`Import boundary violations (${violations.length}):`);
  for (const violation of violations) console.error(`  ${violation}`);
  process.exit(1);
}

console.log(`Import boundaries OK: ${files.length} files checked.`);
