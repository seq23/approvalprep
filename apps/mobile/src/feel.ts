/** The three things a main button can say by touch. The phone engine is passed in (./haptics.ts), so what is
 *  asked of it on each system is testable without a phone. */
export type HapticEngine = {
  /** Android: the system's own touch feedback. It follows the phone's setting and needs no permission. */
  android: (kind: 'tap' | 'success' | 'error') => Promise<unknown>;
  /** iPhone: the Taptic Engine, which iOS keeps silent when the person turned haptics off. */
  impact: () => Promise<unknown>;
  notify: (kind: 'success' | 'error') => Promise<unknown>;
};

export function feel(engine: HapticEngine, os: string) {
  // Never awaited and never able to fail the action it answers: a phone with no motor just stays quiet.
  const say = (ios: () => Promise<unknown>, kind: 'tap' | 'success' | 'error') => {
    if (os !== 'ios' && os !== 'android') return;
    try { void (os === 'ios' ? ios() : engine.android(kind)).catch(() => {}); } catch { /* quiet */ }
  };
  return {
    tap: () => say(engine.impact, 'tap'),
    success: () => say(() => engine.notify('success'), 'success'),
    error: () => say(() => engine.notify('error'), 'error'),
  };
}
