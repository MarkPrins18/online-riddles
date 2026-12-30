import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import en from "@/messages/en.json";
import nl from "@/messages/nl.json";

type Tree = { [key: string]: unknown };
const flatten = (tree: Tree, prefix = ""): Map<string, unknown> =>
  new Map(
    Object.entries(tree).flatMap(([key, value]) =>
      value && typeof value === "object" && !Array.isArray(value) ? [...flatten(value as Tree, `${prefix}${key}.`)] : [[`${prefix}${key}`, value] as const]
    )
  );
const EN = flatten(en);
const NL = flatten(nl);
// "=0 {Questions}" is a plural branch, not a variable.
const variables = (text: string) =>
  [...new Set([...text.matchAll(/(?<!(?:=\d+|one|other|zero|few|many) )\{(\w+)[,}]/g)].map((m) => m[1]))].sort();

const sources = ["app", "components"].flatMap((dir) =>
  (readdirSync(dir, { recursive: true }) as string[])
    .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
    .map((f) => path.join(dir, f))
);

describe("translations", () => {
  it("has the same keys in both languages", () => {
    expect([...NL.keys()].filter((k) => !EN.has(k))).toEqual([]);
    expect([...EN.keys()].filter((k) => !NL.has(k))).toEqual([]);
  });

  it("fills in the same variables in both languages", () => {
    for (const [key, text] of EN) {
      if (typeof text === "string") expect(variables(NL.get(key) as string), key).toEqual(variables(text));
    }
  });

  it("is valid ICU everywhere", () => {
    for (const [locale, messages, flat] of [["en", en, EN], ["nl", nl, NL]] as const) {
      const errors: string[] = [];
      const t = createTranslator({ locale, messages, onError: (e) => errors.push(e.message) });
      for (const [key, text] of flat) {
        if (typeof text !== "string") continue;
        const values = Object.fromEntries(variables(text).map((v) => [v, 2]));
        t(key as never, values as never);
      }
      expect(errors).toEqual([]);
    }
  });

  it("has a text for every key a component asks for", () => {
    const missing: string[] = [];
    for (const file of sources) {
      const code = readFileSync(file, "utf8");
      // Which namespace a variable belongs to isn't always readable from the
      // text (Promise.all), so any namespace used in the file counts.
      const spaces = [...code.matchAll(/(?:useTranslations|getTranslations)\((?:\{ locale, namespace: )?"(\w+)"/g)].map((m) => m[1]);
      const variables = new Set([...code.matchAll(/(?:const |\[)(t\w*)(?:,[^=]*)? = (?:await )?(?:useTranslations|getTranslations|Promise)/g)].map((m) => m[1]));
      for (const variable of variables) {
        for (const [, key] of code.matchAll(new RegExp(`(?<![\\w.])${variable}(?:\\.raw|\\.rich)?\\("([\\w-]+)"`, "g"))) {
          if (!spaces.some((ns) => EN.has(`${ns}.${key}`))) missing.push(`${file}: ${key}`);
        }
      }
    }
    expect([...new Set(missing)]).toEqual([]);
  });
});
