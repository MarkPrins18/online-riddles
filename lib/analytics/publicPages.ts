// Explicit URL allowlist. Never pass through arbitrary routes, queries or hashes.
const publicTitles = new Map([
  ["/", "Detective Nights"],
  ["/nl", "Detective Nights (NL)"],
  ["/community", "Community"],
  ["/nl/community", "Community (NL)"],
]);

export const analyticsChoiceKey = "ors-analytics-choice";
export const analyticsClientKey = "ors-analytics-client";
export const analyticsSessionKey = "ors-analytics-session";

export function publicPage(path: unknown) {
  if (typeof path !== "string") return null;
  const title = publicTitles.get(path);
  return title ? { path, title } : null;
}
