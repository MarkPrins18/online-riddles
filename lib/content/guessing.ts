import type { WeeklyCaseFile } from "./schema";

const ASK_MAX = 10;
const TRIES = 3;

/** Small seeded generator, so the check gives the same answer every time. */
function randomFrom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * How often does someone win a Case of the Week without thinking?
 *  - "clicker": random questions, random answers, random evidence;
 *  - "hunch":   guessed the whole story right away, but doesn't look at what
 *               the answers say: random questions, random evidence.
 * Both use the game's feedback as well as they can. The second is the one that
 * used to win every time.
 */
export function guessingOdds(c: Pick<WeeklyCaseFile, "nl" | "unlocks">, runs = 4000): { clicker: number; hunch: number } {
  const random = randomFrom(20261231);
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  const count = c.nl.questions.length;
  const theory = c.nl.theory;
  const guess = () => theory.map(() => pick([0, 1, 2, 3]));

  function askAtRandom(): number[] {
    const asked: number[] = [];
    while (asked.length < ASK_MAX) {
      const open: number[] = [];
      for (let i = 0; i < count; i++) {
        const locked = c.unlocks[i] && !c.unlocks[i].some((from) => asked.includes(from));
        if (!asked.includes(i) && !locked) open.push(i);
      }
      if (open.length === 0) break;
      asked.push(pick(open));
    }
    return asked;
  }

  function play(knowsAnswers: boolean): boolean {
    const asked = askAtRandom();
    // Per part, the evidence that can still be right as far as they know.
    const left = theory.map(() => [...asked]);
    let answers = knowsAnswers ? theory.map((q) => q.correct) : guess();
    for (let attempt = 0; attempt < TRIES; attempt++) {
      const proof = left.map((options) => pick(options));
      const answersRight = theory.every((q, i) => q.correct === answers[i]);
      if (!answersRight) {
        answers = guess();
        continue;
      }
      const weak = theory.map((q, i) => !q.proof.includes(proof[i]));
      if (!weak.includes(true)) return true;
      // The game names the parts whose evidence falls short.
      weak.forEach((isWeak, i) => {
        left[i] = isWeak ? left[i].filter((x) => x !== proof[i]) : [proof[i]];
      });
    }
    return false;
  }

  function rate(knowsAnswers: boolean): number {
    let wins = 0;
    for (let i = 0; i < runs; i++) if (play(knowsAnswers)) wins++;
    return wins / runs;
  }
  return { clicker: rate(false), hunch: rate(true) };
}
