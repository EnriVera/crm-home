/**
 * The key of a project (PRD-v5 §8.1): 2 to 5 uppercase letters, unique per
 * user. It is the prefix of the task identifier `<KEY>-<n>` (D-v5-6), so
 * the format is strict: letters only, no digits and no dashes, and it
 * starts with a letter.
 *
 * The normalisation is textual (trim + uppercase), never `toLowerCase()` on
 * a locale: the stored key is the one the identifier shows, and the
 * uniqueness is therefore case-insensitive ("web" and "WEB" are the same
 * key).
 */
export const PROJECT_KEY_PATTERN = /^[A-Z]{2,5}$/;

/** The key as it is stored and as it appears in the task identifiers. */
export function normalizeProjectKey(value: string): string {
  return value.trim().toUpperCase();
}

/** Whether a key (already normalised) has the shape PRD-v5 §8.1 demands. */
export function isValidProjectKey(value: string): boolean {
  return PROJECT_KEY_PATTERN.test(value);
}
