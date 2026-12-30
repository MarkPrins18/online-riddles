import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { AnyCase } from "./schema";

export const CONTENT_DIR = path.join(process.cwd(), "content", "cases");

/** Every case in content/cases, in a stable order. */
export function loadCases(): AnyCase[] {
  return (["classic", "witness", "weekly"] as const).flatMap((kind) => {
    const dir = path.join(CONTENT_DIR, kind);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .flatMap((name) => (JSON.parse(readFileSync(path.join(dir, name), "utf8")) as AnyCase[]).map((c) => ({ ...c, kind }) as AnyCase));
  });
}
