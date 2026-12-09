/**
 * Checks that every internal link in the app points at a route that
 * exists, and that no asset reference points at a missing file.
 *
 *   npx tsx scripts/verify-links.ts
 *
 * This exists because three links in the navbar 404ed for weeks without
 * anything noticing: /track-order and /contact had no page, and
 * /logo.png had never existed at all. tsc and eslint cannot catch it —
 * a href is just a string to both of them.
 *
 * Static analysis, not a crawler: it reads the source for href="/..." and
 * src="/..." and checks each against app/ and public/. No dev server
 * needed, so it is cheap enough to run with the others.
 */
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

let passed = 0;
let failed = 0;

function check(label: string, ok: boolean, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS  ${label}${detail ? ` -> ${detail}` : ""}`);
  } else {
    failed++;
    console.log(`  FAIL  ${label}${detail ? ` -> ${detail}` : ""}`);
  }
}

const ROOT = process.cwd();

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "generated") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(full)) out.push(full);
  }
  return out;
}

/** Every route app/ actually serves, as a path. */
function routes(): Set<string> {
  const found = new Set<string>();
  const pages = walk(join(ROOT, "app")).filter((f) => f.endsWith("page.tsx"));

  for (const file of pages) {
    const rel = relative(join(ROOT, "app"), file).replace(/\\/g, "/");
    const path = "/" + rel.replace(/\/?page\.tsx$/, "");
    // Route groups like (marketing) are not part of the URL.
    found.add(path.replace(/\/\([^)]+\)/g, "") || "/");
  }
  return found;
}

/** Does a link match a route, allowing for [id] segments? */
function matches(link: string, route: string): boolean {
  const linkParts = link.split("/").filter(Boolean);
  const routeParts = route.split("/").filter(Boolean);
  if (linkParts.length !== routeParts.length) return false;
  return routeParts.every(
    (part, i) => part.startsWith("[") || part === linkParts[i],
  );
}

const served = routes();
console.log("");
console.log("=== routes app/ serves ===");
for (const route of [...served].sort()) console.log(`  ${route}`);

console.log("");
console.log("=== every navigable link resolves ===");

const sources = [
  ...walk(join(ROOT, "app")),
  ...walk(join(ROOT, "components")),
];

type Found = { link: string; file: string };
const links: Found[] = [];
const assets: Found[] = [];

/**
 * Comments are stripped before scanning.
 *
 * The first run of this script reported a missing /logo.png that was only
 * mentioned in a comment explaining it used to be referenced. A checker
 * that reads prose finds links nobody can click.
 */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

for (const file of sources) {
  const text = stripComments(readFileSync(file, "utf8"));
  const where = relative(ROOT, file).replace(/\\/g, "/");

  // href="/..." including template literals: `/orders/${id}/payment`
  for (const match of text.matchAll(/href=(?:"|\{`)(\/[^"`#?]*)/g)) {
    links.push({ link: match[1], file: where });
  }

  // Also `href: "/menu"` in an object. The navbar builds its links from an
  // array, so without this the one place the bug actually happened would
  // not be scanned at all.
  for (const match of text.matchAll(/href:\s*"(\/[^"#?]*)"/g)) {
    links.push({ link: match[1], file: where });
  }

  for (const match of text.matchAll(/src="(\/[^"]*)"/g)) {
    assets.push({ link: match[1], file: where });
  }
}

const seen = new Set<string>();
for (const { link, file } of links) {
  // Strip a query string and normalise an interpolated segment to [id].
  const path = link.replace(/\$\{[^}]*\}/g, "x").replace(/\/+$/, "") || "/";
  const key = `${path}|${file}`;
  if (seen.has(key)) continue;
  seen.add(key);

  const ok = [...served].some((route) => matches(path, route));
  check(`${path}  (${file})`, ok, ok ? "" : "NO SUCH ROUTE");
}

console.log("");
console.log("=== every local asset exists ===");
if (assets.length === 0) {
  check("no hardcoded local assets to break", true, "none referenced");
} else {
  for (const { link, file } of assets) {
    const ok = existsSync(join(ROOT, "public", link));
    check(`${link}  (${file})`, ok, ok ? "" : "MISSING FROM public/");
  }
}

console.log("");
console.log("=== the links other pages depend on ===");
// Named explicitly: these are the ones that were broken, and a regression
// here would silently strand a customer mid-order again.
for (const required of ["/menu", "/cart", "/checkout", "/track-order", "/contact"]) {
  check(`${required} exists`, served.has(required));
}

console.log("");
console.log(`=== ${passed} passed, ${failed} failed ===`);
console.log("");
if (failed > 0) process.exitCode = 1;
