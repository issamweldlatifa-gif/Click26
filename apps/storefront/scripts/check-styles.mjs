#!/usr/bin/env node
/**
 * Garde-fou sur `app/styles.css`.
 *
 * Pourquoi : le 26 déc. 2026, une réécriture par tranches a supprimé
 * 14,7 Ko de règles (`.desktop-header` avec son `display:none`,
 * `.bottom-bar`, `.splash`, `.searchbar*`, `.lens-*`, les miroirs RTL et
 * six `@keyframes`) sans que rien ne casse au build — l'en-tête desktop
 * s'est mis à s'afficher sur mobile. Ce script échoue si une de ces
 * familles essentielle disparaît, si les accolades ne s'équilibrent plus,
 * ou si le fichier rétrécit anormalement.
 *
 * Il tourne dans `prebuild` : un build ne peut plus partir avec une feuille
 * de style amputée.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, "..", "app", "styles.css");

/** Sélecteurs qui ne doivent JAMAIS disparaître. */
const REQUIRED = [
  ".desktop-header", // avec son display:none hors desktop
  ".bottom-bar",
  ".splash",
  ".searchbar-page",
  ".lens-page",
  ".top-header",
  ".subnav",
  ".hero-rail",
  ".hero-card",
  ".sponsored-card",
];

/** Taille plancher : en dessous, la feuille a été tronquée. */
const MIN_BYTES = 30_000;

const css = await readFile(file, "utf8");
const problems = [];

const open = (css.match(/{/g) ?? []).length;
const close = (css.match(/}/g) ?? []).length;
if (open !== close) problems.push(`accolades déséquilibrées : ${open} « { » pour ${close} « } »`);

if (Buffer.byteLength(css, "utf8") < MIN_BYTES) {
  problems.push(`feuille trop courte (${Buffer.byteLength(css, "utf8")} octets < ${MIN_BYTES})`);
}

for (const selector of REQUIRED) {
  if (!css.includes(`${selector} {`)) problems.push(`règle manquante : ${selector}`);
}

if (problems.length > 0) {
  console.error("styles.css — contrôle échoué :");
  for (const problem of problems) console.error(`  · ${problem}`);
  process.exit(1);
}

console.log(`styles.css — ${REQUIRED.length} familles présentes, ${open} blocs, ${Buffer.byteLength(css, "utf8")} octets.`);
