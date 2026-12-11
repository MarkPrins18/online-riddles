/**
 * Import the Snippers fragments for a pack (see packs/fragments/).
 *
 * Usage:
 *   npm run fragments:import -- packs/fragments/crime-originals-vol1.json
 *
 * The pack and its puzzles must already be imported (npm run puzzles:import).
 * Requires SUPABASE_SERVICE_ROLE_KEY and NEXT_PUBLIC_SUPABASE_URL (.env.local).
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createAdminClient } from "../lib/supabase/admin-client";
import { importPuzzleFragments, validatePuzzleFragmentsPayload } from "../lib/admin/importPuzzleFragments";
import { getErrorMessage } from "../lib/errors";

try {
  process.loadEnvFile(resolve(process.cwd(), ".env.local"));
} catch {
  // No .env.local — fine if the environment already has the vars set.
}

async function main() {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error("Gebruik: npm run fragments:import -- <pad-naar-snippers.json> [...]");
    process.exit(1);
  }

  const supabase = createAdminClient();
  for (const file of files) {
    const payload = validatePuzzleFragmentsPayload(JSON.parse(await readFile(resolve(process.cwd(), file), "utf-8")));
    const result = await importPuzzleFragments(supabase, payload);
    console.log(`${payload.pack}: ${result.upserted} snipper(s) opgeslagen`);
    for (const title of result.missingTitles) console.log(`  niet gevonden in de pack: "${title}"`);
  }
}

main().catch((error) => {
  console.error(getErrorMessage(error, String(error)));
  process.exit(1);
});
