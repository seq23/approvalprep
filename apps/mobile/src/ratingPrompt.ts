import type { LetterDatabase } from './letterStorage';
// The one store rating ask (launch kit, 21 Nov 2026). It uses only the platform's own sheet
// (expo-store-review: SKStoreReviewController on iOS, Play In-App Review on Android), which
// decides itself whether to show and caps how often (Apple: 3 times in 365 days). On top of that:
// - it follows a real success only: a letter saved as mailed, after the save succeeded;
// - never in the first day after the app was first opened, and never on the web preview;
// - at most once per app version (Apple's own guidance), whatever the platform would allow; when the
//   version cannot be read, at most once per install (an unknown version never earns a second ask);
// - no satisfaction question before the sheet (review gating is banned by Google policy and the FTC).
export const FIRST_DAY_MS = 86_400_000;

export interface ReviewSheet { isAvailableAsync(): Promise<boolean>; requestReview(): Promise<void> }
export interface RatingState { firstOpenedAt(now: Date): Promise<Date>; asked(version: string | null): Promise<boolean>; markAsked(now: Date, version: string | null): Promise<void> }

/** The ask state lives beside the letters, on this phone only. */
export async function ratingState(db: LetterDatabase): Promise<RatingState> {
  await db.execAsync('CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);');
  const read = async (key: string) => (await db.getAllAsync<{ value: string }>('SELECT value FROM app_state WHERE key = ?', key))[0]?.value;
  return {
    async firstOpenedAt(now) {
      const saved = await read('first_opened_at');
      if (saved && Number.isFinite(Date.parse(saved))) return new Date(saved);
      await db.runAsync('INSERT OR IGNORE INTO app_state (key, value) VALUES (?, ?)', 'first_opened_at', now.toISOString());
      return new Date((await read('first_opened_at')) ?? now.toISOString());
    },
    async asked(version) {
      if (!await read('rating_asked_at')) return false;
      const askedIn = await read('rating_asked_version');
      // An ask from before versions were kept counts as this version's ask, so nobody is asked
      // twice in one version; the next version may ask once.
      if (askedIn === undefined && version) {
        await db.runAsync('INSERT OR IGNORE INTO app_state (key, value) VALUES (?, ?)', 'rating_asked_version', version);
        return true;
      }
      return !version || !askedIn || askedIn === version;
    },
    async markAsked(now, version) {
      await db.runAsync('INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)', 'rating_asked_at', now.toISOString());
      await db.runAsync('INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)', 'rating_asked_version', version ?? '');
    },
  };
}

export type RatingResult = 'asked' | 'already-asked' | 'first-day' | 'unavailable' | 'failed';

/** Call only after a letter is saved as mailed. Never throws: a rating ask must not spoil the save.
 *  `version` is the app's own version (1.0.1); null when it cannot be read. */
export async function askForRatingAfterMailing(deps: { state: RatingState; sheet: ReviewSheet; version: string | null }, now = new Date()): Promise<RatingResult> {
  try {
    const version = deps.version?.trim() || null;
    if (await deps.state.asked(version)) return 'already-asked';
    const first = await deps.state.firstOpenedAt(now);
    if (now.getTime() - first.getTime() < FIRST_DAY_MS) return 'first-day';
    if (!await deps.sheet.isAvailableAsync()) return 'unavailable';
    // Marked before the sheet opens, so a crash mid-sheet can never lead to a second ask.
    await deps.state.markAsked(now, version);
    await deps.sheet.requestReview();
    return 'asked';
  } catch { return 'failed'; }
}
