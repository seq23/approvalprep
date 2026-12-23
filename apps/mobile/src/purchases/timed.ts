// A time limit on everything that happens after payment: on a weak signal a request can hang for
// good, leaving a paid buyer staring at "Checking…". A timeout throws DOWNLOAD_TIMED_OUT, which the
// screens show as "did not finish" with a retry (./outcome.ts).
export const SERVER_LIMIT_MS = 30_000;
export const FILE_LIMIT_MS = 120_000;

/** `work` gets a signal for fetch; the limit holds even for work that ignores it. */
export async function within<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => { stop.abort(); reject(Error('DOWNLOAD_TIMED_OUT')); }, ms); });
  try { return await Promise.race([work(stop.signal), late]); } finally { clearTimeout(timer); }
}

/** The part of expo-file-system/legacy a download needs; a late one is cancelled, not left writing. */
export interface DownloadFs<R> { createDownloadResumable(url: string, to: string): { downloadAsync(): Promise<R | undefined>; cancelAsync(): Promise<void> } }
export async function downloadWithin<R>(fs: DownloadFs<R>, url: string, to: string, ms: number = FILE_LIMIT_MS): Promise<R> {
  const task = fs.createDownloadResumable(url, to);
  return within(ms, async signal => {
    signal.addEventListener('abort', () => { void task.cancelAsync().catch(() => {}); });
    const done = await task.downloadAsync();
    if (!done) throw Error('DOWNLOAD_TIMED_OUT');
    return done;
  });
}
