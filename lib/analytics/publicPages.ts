// Explicit URL allowlist. Never pass through arbitrary routes, queries or hashes.
const publicTitles = new Map([
  ["/", "Detective Nights"],
  ["/nl", "Detective Nights (NL)"],
  ["/cases", "Cases"],
  ["/nl/cases", "Cases (NL)"],
  ["/weekly", "Case of the Week"],
  ["/nl/weekly", "Case of the Week (NL)"],
  ["/community", "Community"],
  ["/nl/community", "Community (NL)"],
]);

export const analyticsChoiceKey = "ors-google-tag-choice-v1";

export function publicPage(path: unknown) {
  if (typeof path !== "string") return null;
  const title = publicTitles.get(path);
  return title ? { path, title } : null;
}
