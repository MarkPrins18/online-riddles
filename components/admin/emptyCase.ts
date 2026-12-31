import type { CaseData, CaseKind } from "@/lib/supabase/admin";

const repeat = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i));

/** A blank case with the right number of everything, so the form shows what's needed. */
export function emptyCase(kind: CaseKind): CaseData {
  const text = () => {
    const story = { title: "", scenario: "", solution: "", hints: ["", ""] };
    const options = () => ["", "", "", ""];
    if (kind === "classic") return { ...story, facts: [{ kind: "core", text: "" }, { kind: "core", text: "" }] };
    if (kind === "witness") return { ...story, statements: repeat(8, () => ({ role: "", text: "" })), questions: repeat(3, (i) => ({ prompt: "", options: options(), correct: i })) };
    return {
      ...story,
      questions: repeat(14, () => ({ text: "", answer: "no", reply: "" })),
      theory: repeat(3, (i) => ({ prompt: "", options: options(), correct: i, proof: [] as number[] })),
    };
  };
  return {
    kind, slug: "", theme: "Mysterie", difficulty: "medium", mood: "mild", minutes: kind === "weekly" ? 8 : 12, familyFriendly: false, tags: [],
    ...(kind === "classic" ? { open: false } : {}),
    ...(kind === "weekly" ? { unlocks: {} } : {}),
    nl: text(), en: text(),
  };
}
