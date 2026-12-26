// مولّد هوية Click26: يقرا design/identity.json ويكتب app/generated/brand.css.
// القاعدة: الصفحات ما تكتبش قيم — تقرا المتغيّرات. أي تبديل في الهوية يمرّ من هنا.
//
//   node scripts/build-brand.mjs          # يكتب الملف
//   node scripts/build-brand.mjs --check  # يفشل إذا المولَّد ما يمشيش مع المصدر
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const SOURCE = join(ROOT, 'design/identity.json');
const TARGET = join(ROOT, 'app/generated/brand.css');

const id = JSON.parse(readFileSync(SOURCE, 'utf8'));

const camel = (key) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const kebab = (key) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const fontFaces = id.fonts
  .map((font) => {
    const parts = [
      `  font-family: "${font.family}";`,
      `  src: url(${font.file}) format("woff2");`,
      `  font-weight: ${font.weight};`,
      font.stretch ? `  font-stretch: ${font.stretch};` : null,
      `  font-style: ${font.style};`,
      '  font-display: swap;',
    ].filter(Boolean);
    return `@font-face {\n${parts.join('\n')}\n}`;
  })
  .join('\n\n');

const stack = id.fonts.map((font) => `"${font.family}"`).join(', ');
const colorVars = Object.entries(id.colors)
  .map(([key, value]) => `  --${camel(key)}: ${value};`)
  .join('\n');
const typeVars = Object.entries(id.type)
  .map(([key, value]) => `  --fs-${kebab(key)}: ${value}px;`)
  .join('\n');
const lineVars = Object.entries(id.lineHeight)
  .map(([key, value]) => `  --lh-${kebab(key)}: ${value};`)
  .join('\n');
const weightVars = Object.entries(id.weight)
  .map(([key, value]) => `  --fw-${kebab(key)}: ${value};`)
  .join('\n');
const geomVars = Object.entries(id.geometry)
  .map(([key, value]) => `  --${kebab(key)}: ${value}px;`)
  .join('\n');

const css = `/* GENERATED — لا تُعدّل هذا الملف. المصدر design/identity.json (v${id.version}). */
/* أعِد التوليد بـ: node scripts/build-brand.mjs */

${fontFaces}

:root {
  /* الهوية */
  --brand-name: "${id.name}";
  --font-stack: ${stack}, system-ui, sans-serif;

  /* الألوان — أدوار، مو ألوان */
${colorVars}

  /* السلم الطباعي */
${typeVars}

  /* ارتفاعات السطر */
${lineVars}

  /* الأوزان */
${weightVars}

  /* الهندسة */
${geomVars}
}
`;

if (process.argv.includes('--check')) {
  if (!existsSync(TARGET)) {
    console.error('brand: الملف المولَّد غير موجود — شغّل node scripts/build-brand.mjs');
    process.exit(1);
  }
  const current = readFileSync(TARGET, 'utf8');
  if (current !== css) {
    console.error('brand: المولَّد ما يمشيش مع identity.json — أعِد التوليد');
    process.exit(1);
  }
  console.log(`brand: ok (v${id.version}, ${id.fonts.length} fonts, ${Object.keys(id.colors).length} colors)`);
  process.exit(0);
}

mkdirSync(dirname(TARGET), { recursive: true });
writeFileSync(TARGET, css);
console.log(`brand: كتبت ${TARGET} (v${id.version}, ${id.fonts.length} fonts, ${Object.keys(id.colors).length} colors)`);
