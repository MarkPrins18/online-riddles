import { writeFileSync } from "node:fs";
import path from "node:path";
import { buildSql } from "@/lib/content/buildSql";
import { loadCases } from "@/lib/content/load";
import { validateCases } from "@/lib/content/schema";

/**
 *   npm run cases:check            check every case in content/cases
 *   npm run cases:build            check, then write supabase/content/cases.sql
 */
const OUTPUT = path.join("supabase", "content", "cases.sql");
const cases = loadCases();
const problems = validateCases(cases);
for (const p of problems) console.error(`✗ ${p.slug}: ${p.message}`);

const count = (key: (c: (typeof cases)[number]) => string) => {
  const totals: Record<string, number> = {};
  for (const c of cases) totals[key(c)] = (totals[key(c)] ?? 0) + 1;
  return Object.entries(totals).sort().map(([k, n]) => `${k} ${n}`).join(", ");
};
console.log(`${cases.length} zaken`);
console.log(`  soort:         ${count((c) => c.kind)}`);
console.log(`  status:        ${count((c) => c.review?.status ?? "?")}`);
console.log(`  moeilijkheid:  ${count((c) => c.difficulty)}`);
console.log(`  sfeer:         ${count((c) => c.mood)}`);
console.log(`  thema:         ${count((c) => c.theme)}`);
console.log(`  voor gezinnen: ${cases.filter((c) => c.familyFriendly).length}`);
console.log(`  met Vertelkaart: ${cases.filter((c) => c.kind === "classic" && c.open).length}`);

if (problems.length > 0) {
  console.error(`\n${problems.length} probleem/problemen. Er is niets geschreven.`);
  process.exit(1);
}
if (process.argv[2] === "build") {
  writeFileSync(OUTPUT, buildSql(cases));
  console.log(`\nGeschreven: ${OUTPUT}`);
}
