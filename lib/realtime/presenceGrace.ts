/**
 * Presence drops someone the instant their socket closes, which is also what
 * a page reload or walking into a lift looks like. Before the app says
 * "the Narrator is gone", they get a few seconds to come back.
 */
export function createPresenceGrace(onChange: (online: Set<string>) => void, graceMs = 8000) {
  let present = new Set<string>();
  const leaving = new Map<string, ReturnType<typeof setTimeout>>();
  const emit = () => onChange(new Set([...present, ...leaving.keys()]));

  return {
    update(ids: string[]) {
      const next = new Set(ids);
      for (const id of present) {
        if (next.has(id) || leaving.has(id)) continue;
        leaving.set(id, setTimeout(() => {
          leaving.delete(id);
          emit();
        }, graceMs));
      }
      for (const id of next) {
        clearTimeout(leaving.get(id));
        leaving.delete(id);
      }
      present = next;
      emit();
    },
    stop() {
      for (const timer of leaving.values()) clearTimeout(timer);
      leaving.clear();
    },
  };
}
