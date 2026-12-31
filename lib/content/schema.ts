import type { CaseMood, SensitiveTag } from "@/types/case";
import type { PuzzleDifficulty } from "@/types/puzzle";

export const THEMES = ["Crime", "Sci-Fi", "Absurd", "Mysterie", "Horror", "Spionage"] as const;
export const TAGS: SensitiveTag[] = ["death", "grief", "illness", "violence", "crime", "accident", "addiction", "animal-harm", "fear"];
export const LOCALES = ["nl", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export type ReviewStatus = "draft" | "validated" | "edited" | "playtested";

type Base = {
  slug: string;
  theme: (typeof THEMES)[number];
  difficulty: PuzzleDifficulty;
  mood: CaseMood;
  minutes: number;
  familyFriendly: boolean;
  tags: SensitiveTag[];
};
type Theory = { prompt: string; options: string[]; correct: number };
/** `proof`: the questions that really settle this part. A player has to point at one of them. */
type ProvenTheory = Theory & { proof: number[] };
type Story = { title: string; scenario: string; solution: string; hints: string[] };

export type ClassicCase = Base & {
  kind: "classic";
  legacyTitle?: string;
  open: boolean;
  review: { status: ReviewStatus; twist: string; clue: string; alternative: string };
} & Record<Locale, Story & { facts: Array<{ kind: "core" | "detail"; text: string }> }>;

export type WitnessCase = Base & {
  kind: "witness";
  review: { status: ReviewStatus; proof: string; traps: string };
} & Record<Locale, Story & { statements: Array<{ role: string; text: string }>; questions: Theory[] }>;

export type WeeklyCaseFile = Base & {
  kind: "weekly";
  number: number;
  publishOn: string;
  unlocks: Record<string, number[]>;
  review: { status: ReviewStatus; path: string; twist: string; clue: string; alternative: string };
} & Record<Locale, Story & { questions: Array<{ text: string; answer: "yes" | "no" | "irrelevant"; reply: string }>; theory: ProvenTheory[] }>;

export type AnyCase = ClassicCase | WitnessCase | WeeklyCaseFile;

const words = (text: string) => text.trim().split(/\s+/).length;
const between = (n: number, min: number, max: number) => n >= min && n <= max;
/** Significant words of a text, for spotting near-copies and titles that give the answer away. */
const tokens = (text: string) => new Set((text.toLowerCase().match(/[a-zà-ÿ]{5,}/g) ?? []));

export type Problem = { slug: string; message: string };

/**
 * The mechanical half of the quality standard (content/README.md). It can't
 * tell whether a case is any good, only that nothing is missing, broken or
 * different between the languages. Passing makes a case "validated" at most.
 */
export function validateCases(cases: AnyCase[]): Problem[] {
  const problems: Problem[] = [];
  const seen = new Set<string>();
  const titles = new Map<string, string>();

  for (const c of cases) {
    const fail = (message: string) => problems.push({ slug: c.slug, message });
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.slug) || c.slug.length > 60) fail("slug moet kleine letters, cijfers en streepjes zijn");
    if (seen.has(c.slug)) fail("slug bestaat al");
    seen.add(c.slug);
    if (!THEMES.includes(c.theme)) fail(`onbekend thema ${c.theme}`);
    if (!["easy", "medium", "hard"].includes(c.difficulty)) fail("onbekende moeilijkheid");
    if (!["mild", "dark", "intense"].includes(c.mood)) fail("onbekende sfeer");
    if (!between(c.minutes, 3, 60)) fail("minutes moet 3 tot 60 zijn");
    for (const tag of c.tags) if (!TAGS.includes(tag)) fail(`onbekend label ${tag}`);
    if (c.familyFriendly && c.mood !== "mild") fail("familyFriendly kan alleen bij mood mild");
    if (c.mood === "mild" && c.tags.some((t) => ["death", "violence", "animal-harm"].includes(t))) fail("mild met dood, geweld of dierenleed");
    if (!["draft", "validated", "edited", "playtested"].includes(c.review?.status)) fail("review.status ontbreekt");

    for (const locale of LOCALES) {
      const text = c[locale];
      if (!text) {
        fail(`taal ${locale} ontbreekt`);
        continue;
      }
      const f = (message: string) => fail(`${locale}: ${message}`);
      const all = JSON.stringify(text);
      if (/[—–]/.test(all)) f("bevat een gedachtestreepje");
      if (/\b(TODO|lorem|undefined)\b/i.test(all)) f("bevat een restant");
      if (!between(words(text.title), 1, 9) || text.title.length > 60) f("titel te lang");
      if (titles.has(`${locale}:${text.title.toLowerCase()}`)) f(`zelfde titel als ${titles.get(`${locale}:${text.title.toLowerCase()}`)}`);
      titles.set(`${locale}:${text.title.toLowerCase()}`, c.slug);
      if (!between(words(text.scenario), 15, 95)) f(`verhaal heeft ${words(text.scenario)} woorden`);
      if (!between(words(text.solution), 20, 130)) f(`oplossing heeft ${words(text.solution)} woorden`);
      if (text.hints.length < 2 || text.hints.length > 3) f("2 of 3 hints nodig");
      if (new Set(text.hints).size !== text.hints.length) f("dubbele hint");
    }
    const { nl, en } = c;
    if (!nl || !en) continue;
    if (nl.hints.length !== en.hints.length) fail("aantal hints verschilt per taal");

    if (c.kind === "classic") {
      for (const locale of LOCALES) {
        const core = c[locale].facts.filter((x) => x.kind === "core").length;
        const detail = c[locale].facts.length - core;
        if (!between(core, 2, 4)) fail(`${locale}: ${core} kernfeiten`);
        if (detail > 3) fail(`${locale}: te veel details`);
        for (const fact of c[locale].facts) if (fact.text.length > 160) fail(`${locale}: feit te lang`);
      }
      if (c.nl.facts.map((x) => x.kind).join() !== c.en.facts.map((x) => x.kind).join()) fail("feiten verschillen per taal");
      if (!c.review.twist || !c.review.clue || !c.review.alternative) fail("review is niet ingevuld");
    }

    const theories = c.kind === "witness" ? ([c.nl.questions, c.en.questions] as const) : c.kind === "weekly" ? ([c.nl.theory, c.en.theory] as const) : null;
    if (theories) {
      for (const [index, theory] of theories.entries()) {
        if (theory.length !== 3) fail(`${LOCALES[index]}: precies 3 reconstructievragen nodig`);
        for (const q of theory) {
          if (q.options.length !== 4 || new Set(q.options).size !== 4) fail(`${LOCALES[index]}: 4 verschillende opties nodig`);
          if (!between(q.correct, 0, 3)) fail(`${LOCALES[index]}: correct buiten bereik`);
          // The longest or shortest option by far is a tell.
          const others = q.options.filter((_, i) => i !== q.correct).map((o) => o.length);
          const right = q.options[q.correct]?.length ?? 0;
          if (right > Math.max(...others) * 1.35 || right < Math.min(...others) * 0.6) fail(`${LOCALES[index]}: de juiste optie valt op door zijn lengte (${q.prompt})`);
        }
      }
      const answers = theories.map((theory) => theory.map((q) => q.correct).join());
      if (answers[0] !== answers[1]) fail("juiste antwoorden verschillen per taal");
      if (new Set(theories[0].map((q) => q.correct)).size === 1) fail("juiste antwoord staat steeds op dezelfde plek");
    }
    if (c.kind === "witness") {
      for (const locale of LOCALES) {
        if (c[locale].statements.length !== 8) fail(`${locale}: precies 8 verklaringen nodig`);
        if (new Set(c[locale].statements.map((s) => s.role)).size !== c[locale].statements.length) fail(`${locale}: dubbele rol`);
        for (const s of c[locale].statements) if (!between(words(s.text), 12, 60)) fail(`${locale}: verklaring van ${s.role} heeft ${words(s.text)} woorden`);
      }
    }
    if (c.kind === "weekly") {
      const count = c.nl.questions.length;
      if (count < 12 || c.en.questions.length !== count) fail("minstens 12 vragen, evenveel in beide talen");
      if (c.nl.questions.map((q) => q.answer).join() !== c.en.questions.map((q) => q.answer).join()) fail("antwoorden verschillen per taal");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(c.publishOn) || new Date(`${c.publishOn}T00:00:00Z`).getUTCDay() !== 1) fail("publishOn moet een maandag zijn");
      const proofs = c.nl.theory.map((q) => q.proof ?? []);
      if (JSON.stringify(proofs) !== JSON.stringify(c.en.theory.map((q) => q.proof ?? []))) fail("bewijs verschilt per taal");
      for (const proof of proofs) {
        if (!between(proof.length, 1, 4) || proof.some((i) => !between(i, 0, count - 1))) fail("elk onderdeel heeft 1 tot 4 bestaande vragen als bewijs nodig");
        if (!proof.some((i) => c.unlocks[i])) fail("minstens één bewijs per onderdeel moet achter een vervolgvraag zitten");
      }
      if (proofs.flat().length - new Set(proofs.flat()).size > 1) fail("de onderdelen leunen te veel op hetzelfde bewijs");
      const locked = Object.entries(c.unlocks);
      if (locked.length < 4) fail("te weinig vervolgvragen");
      for (const [key, from] of locked) {
        if (!between(Number(key), 0, count - 1) || from.length === 0 || from.some((i) => !between(i, 0, count - 1) || i === Number(key))) fail(`ongeldige vergrendeling ${key}`);
      }
      // Every question must be reachable from the open ones.
      const reachable = new Set(Array.from({ length: count }, (_, i) => i).filter((i) => !c.unlocks[i]));
      for (let changed = true; changed; ) {
        changed = false;
        for (const [key, from] of locked) if (!reachable.has(Number(key)) && from.some((i) => reachable.has(i))) changed = !!reachable.add(Number(key));
      }
      if (reachable.size !== count) fail("niet elke vraag is bereikbaar");
    }
  }

  const weekly = cases.filter((c): c is WeeklyCaseFile => c.kind === "weekly");
  for (const key of ["number", "publishOn"] as const) {
    weekly.forEach((c, i) => {
      if (weekly.findIndex((other) => other[key] === c[key]) !== i) problems.push({ slug: c.slug, message: `${key} is al gebruikt` });
    });
  }

  // Near-copies: two stories sharing most of their significant words.
  const bags = cases.filter((c) => c.nl).map((c) => ({ slug: c.slug, bag: tokens(`${c.nl.scenario} ${c.nl.solution}`) }));
  for (let i = 0; i < bags.length; i++) {
    for (let j = i + 1; j < bags.length; j++) {
      const shared = [...bags[i].bag].filter((w) => bags[j].bag.has(w)).length;
      if (shared / Math.min(bags[i].bag.size, bags[j].bag.size) > 0.45) problems.push({ slug: bags[i].slug, message: `lijkt sterk op ${bags[j].slug}` });
    }
  }
  return problems;
}
