// Exports the FIN HOLD dossier as a printable bundle for a lawyer/accountant.
//
// Markdown is converted to a self-contained RTL HTML page (no dependencies) so a
// specialist can open it in a browser and save it as PDF; the .md sources travel
// alongside for anyone who prefers text. Content only: the bundle carries no
// names, balances, contracts or credentials.
//
//   node scripts/export-dossier.mjs
//   cd exports && zip -qr FIN-HOLD-Dossier.zip FIN-HOLD-Dossier
//
// Generated output lives in exports/ and is not committed.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const ROOT = process.cwd();
const OUT = join(ROOT, 'exports/FIN-HOLD-Dossier');
mkdirSync(OUT, { recursive: true });

// Bundle: ASCII file names (zip-portable), Arabic titles inside.
const FILES = [
  ['02-governance', 'docs/Governance.md', 'الحوكمة وبوابات القرار'],
  ['03-start', 'docs/START.md', 'بداية العمل والحدود (HOLD)'],
  ['04-fin-flow-map', 'docs/architecture/FIN-Flow-Map.md', 'خريطة تدفّق المال وقرارات المؤسس'],
  ['05-key-ownership', 'docs/architecture/Key-Ownership.md', 'ملكية المفاتيح والأختام'],
  ['06-core-module-map', 'docs/architecture/Core-Module-Map.md', 'خريطة وحدات النواة والملكية'],
  ['07-deployed-topology', 'docs/architecture/Deployed-Topology.md', 'ما هو منشور فعلاً'],
  ['08-deploy-units', 'docs/architecture/Deploy-Units.md', 'وحدات النشر والمشغّل'],
  ['09-legal-agenda', 'docs/legal/README.md', 'سجل الاستشارة القانونية'],
  ['10-decisions', 'docs/DECISIONS.md', 'سجل القرارات المفتوحة'],
  ['11-company-policies', 'docs/legal/Company-Policies.md', 'سياسات الشركة وسياسات الخدمة'],
  ['12-contract-templates', 'docs/legal/Contract-Templates.md', 'نماذج العقود (تاجر · حريف · نقل · نقطة · كشك · عمل)'],
  ['13-master-register', 'docs/legal/Master-Register.md', 'الحصر الموحّد — شنعملو (اقرا هذا أولاً)'],
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const nameOf = (href) => {
  const hit = FILES.find(([, path]) => href.endsWith(basename(path)) || href.endsWith(path));
  return hit ? `${hit[0]}.html` : null;
};

function inline(text) {
  let out = esc(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    const target = nameOf(href);
    return target ? `<a href="${target}">${label}</a>` : `<span class="ref">${label}</span>`;
  });
  return out;
}

function mdToHtml(md) {
  const lines = md.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    if (/^\s*\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++].trim());
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(2).map(cells);
      out.push('<table><thead><tr>' + head.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' +
        body.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) { const n = h[1].length; out.push(`<h${n}>${inline(h[2])}</h${n}>`); i += 1; continue; }
    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${inline(buf.join(' '))}</blockquote>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items = [];
      while (i < lines.length && (/^\s*[-*]\s+/.test(lines[i]) || /^\s*\d+\.\s+/.test(lines[i]))) {
        items.push(lines[i++].replace(/^\s*(?:[-*]|\d+\.)\s+/, ''));
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>` + items.map((t) => `<li>${inline(t)}</li>`).join('') + `</${tag}>`);
      continue;
    }
    if (/^---+$/.test(line.trim())) { out.push('<hr>'); i += 1; continue; }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*\||>\s?|\s*[-*]\s|\s*\d+\.\s|---+$)/.test(lines[i])) buf.push(lines[i++]);
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }
  return out.join('\n');
}

const page = (title, inner) => `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>${title}</title>
<style>
  @page { size: A4; margin: 18mm 14mm; }
  body { font: 15px/1.75 "Segoe UI", "Noto Naskh Arabic", "Times New Roman", serif; color:#14202e; max-width: 900px; margin: 0 auto; padding: 24px; }
  h1 { font-size: 26px; border-bottom: 3px solid #1455b2; padding-bottom: 8px; page-break-before: always; page-break-after: avoid; }
  h2 { font-size: 20px; margin-top: 26px; color:#1455b2; page-break-after: avoid; }
  h3 { font-size: 17px; page-break-after: avoid; }
  table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 12.5px; page-break-inside: auto; }
  th, td { border: 1px solid #c8d4e4; padding: 6px 8px; text-align: right; vertical-align: top; }
  th { background: #eef3fb; }
  code { background: #f2f5fa; padding: 1px 4px; border-radius: 4px; font-family: ui-monospace, monospace; direction: ltr; display: inline-block; }
  blockquote { border-right: 4px solid #1455b2; background:#f7faff; margin: 14px 0; padding: 8px 14px; }
  .ref { color:#1455b2; }
  .nav { background:#f4f7fc; border:1px solid #d7e3f7; border-radius:10px; padding:14px 18px; margin: 18px 0; }
  .nav a { display:block; margin:4px 0; }
  .meta { color:#5b6f88; font-size:13px; }
  @media print { .nav { page-break-inside: avoid; } }
</style></head><body>${inner}</body></html>`;

// 1) main dossier
const dossierMd = readFileSync(join(ROOT, 'docs/legal/FIN-HOLD-Dossier.md'), 'utf8');
writeFileSync(join(OUT, '01-FIN-HOLD-Dossier.md'), dossierMd);
writeFileSync(join(OUT, '01-FIN-HOLD-Dossier.html'), page('دوسي رفع HOLD — FIN', mdToHtml(dossierMd)));

// 2) supporting documents
const nav = [];
for (const [name, path, title] of FILES) {
  const md = readFileSync(join(ROOT, path), 'utf8');
  writeFileSync(join(OUT, `${name}.md`), md);
  writeFileSync(join(OUT, `${name}.html`), page(title, mdToHtml(md)));
  nav.push([`${name}.html`, title]);
}

// 3) index
const index = `<h1>حزمة عرض — رفع HOLD عن المال (FIN / C26 Pay)</h1>
<p class="meta">أُعدّت من مستودع Click26 · الفرع arena/85b92e77-click26 · 24 ديسمبر 2026</p>
<div class="nav">
  <strong>المطلوب من المختص:</strong>
  <ol>
    <li>مراجعة <a href="01-FIN-HOLD-Dossier.html">الدوسي</a> (18 بوابة · 12 قرار · 10 متطلبات تقنية).</li>
    <li>الإجابة كتابةً على <em>7 أسئلة للمحامي</em> (القسم 7) و/أو <em>G6–G9</em> للمحاسب.</li>
    <li>تحديد البوابات التي لا يمكن إغلاقها في هذا النموذج، وبدائلها.</li>
  </ol>
</div>
<h2>محتوى الحزمة</h2>
<ul>
  <li><a href="01-FIN-HOLD-Dossier.html">01 · دوسي رفع HOLD</a> — الوثيقة الأساسية</li>
  ${nav.map(([href, title]) => `<li><a href="${href}">${title}</a></li>`).join('\n  ')}
</ul>
<h2>كيف تقرأ</h2>
<ul>
  <li>كل ملف بصيغة <code>.html</code> يُفتح في المتصفّح ويُطبع إلى PDF (Ctrl+P → Save as PDF) بترتيب عربي سليم.</li>
  <li>النسخ <code>.md</code> مرفقة لمن يفضّل النص الأصلي.</li>
  <li>الوثائق هنا <strong>قوالب وقرارات</strong>: لا تحتوي أسماء أشخاص ولا أرصدة ولا عقوداً ولا أسراراً.</li>
</ul>
<h2>حدود هذه الحزمة</h2>
<blockquote>
هذه الحزمة <strong>لا ترفع</strong> HOLD، ولا تُعدّ رأياً قانونياً أو محاسبياً. أُعدّت بتحليل آلي هندسي/أمني
لتُعرض على مختص مرخّص. النسخة المعبّأة بالإجابات والأسماء والعقود <strong>لا تُرفع إلى المستودع</strong>.
</blockquote>
<h2>الحكم الحالي في سطر</h2>
<p>الكود قادر على تنفيذ منطق مالي متسق في الاختبار، لكن الصلاحية القانونية والمحاسبية غائبة، وثلاثة عناصر تشغيلية حرجة (نسخة احتياطية مُختبرة، مراقبة، خطة حادث) غير موجودة. <strong>رفع HOLD اليوم غير مبرَّر.</strong></p>`;
writeFileSync(join(OUT, '00-index.html'), page('حزمة عرض — دوسي FIN', index));
writeFileSync(join(OUT, '00-index.md'), '# حزمة عرض — دوسي FIN\n\nافتح 00-index.html في المتصفّح.\n');
console.log('built', FILES.length + 2, 'documents');
