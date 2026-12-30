import { describe, expect, it } from "vitest";
import { makeQuestion, makeRoom } from "@/lib/testing/fixtures";
import { createLiveBuffer } from "./liveBuffer";
import { gameReducer, initialGameState, type GameAction, type GameState } from "./reducer";

function setup() {
  let state: GameState = { ...initialGameState, room: makeRoom() };
  const buffer = createLiveBuffer((action: GameAction) => {
    state = gameReducer(state, action);
  }, (id) => id === "case-1");
  return { buffer, read: () => state, apply: (rows: GameState["questions"]) => { state = gameReducer(state, { type: "QUESTIONS_RELOADED", payload: rows }); } };
}
const later = <T,>(value: T) => { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => (resolve = r)); return { promise, finish: () => resolve(value) }; };

describe("createLiveBuffer", () => {
  it("keeps a question that arrives while an older copy is being loaded", async () => {
    const { buffer, read, apply } = setup();
    const fetched = later([makeQuestion({ id: "old" })]);
    const loading = buffer.load(fetched.promise, apply);
    buffer.live({ type: "QUESTION_ASKED", payload: makeQuestion({ id: "new" }) });
    buffer.live({ type: "QUESTION_ANSWERED", payload: makeQuestion({ id: "old", answer: "yes" }) });
    fetched.finish();
    await loading;
    expect(read().questions.map((q) => [q.id, q.answer])).toEqual([["old", "yes"], ["new", null]]);
  });

  it("doesn't show a question twice when the copy already had it", async () => {
    const { buffer, read, apply } = setup();
    const fetched = later([makeQuestion({ id: "new" })]);
    const loading = buffer.load(fetched.promise, apply);
    buffer.live({ type: "QUESTION_ASKED", payload: makeQuestion({ id: "new" }) });
    fetched.finish();
    await loading;
    expect(read().questions).toHaveLength(1);
  });

  it("doesn't carry a question over into the next case", async () => {
    const { buffer, read, apply } = setup();
    const fetched = later([] as GameState["questions"]);
    const loading = buffer.load(fetched.promise, apply);
    buffer.live({ type: "QUESTION_ASKED", payload: makeQuestion({ id: "stale", puzzle_id: "previous-case" }) });
    fetched.finish();
    await loading;
    expect(read().questions).toEqual([]);
  });

  it("never takes a revealed solution off the screen again", () => {
    const puzzle = { id: "case-1", title: "T", scenario: "S", solution: "It was him." } as NonNullable<GameState["puzzle"]>;
    let state = gameReducer(initialGameState, { type: "PUZZLE_LOADED", payload: puzzle });
    state = gameReducer(state, { type: "HYDRATE", payload: { puzzle: { ...puzzle, solution: null } as unknown as typeof puzzle } });
    expect(state.puzzle?.solution).toBe("It was him.");
    state = gameReducer(state, { type: "PUZZLE_LOADED", payload: { ...puzzle, id: "case-2", solution: null } as unknown as typeof puzzle });
    expect(state.puzzle?.id).toBe("case-2");
  });
});
