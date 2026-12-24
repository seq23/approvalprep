// The boxes on screen, so anything that leaves a screen can end typing first. Kept apart from ui.tsx
// and nav.tsx, which both need it and already import one another one way.

/** A Field on screen that a Next / Save / Send / Back can make finish editing. */
export interface OpenField { focused(): boolean; finish(wait: number): Promise<void> }
export const openFields = new Set<OpenField>();
const listeners = new Set<() => void>();
/** A box gained or lost focus. */
export const typingChanged = () => { for (const tell of [...listeners]) tell(); };
export const onTypingChange = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
/** Whether a box is being typed in now. */
export const typing = () => [...openFields].some(f => f.focused());

/** How long a Next waits for the box's end-of-editing text before going on with what it has. */
export const FLUSH_WAIT_MS = 500;
/** Call before reading any typed value on Next, Save or Send, and before leaving the screen. When the
 * phone is busy, the box can hold letters whose change events have not reached the app yet (sim retest:
 * "…shows the payment cle" saved for "…cleared March 2"). This ends editing in the focused box and
 * waits for its end-of-editing event, which carries the box's whole text, so the parent has heard every
 * letter when it resolves. */
export function flushFields(wait = FLUSH_WAIT_MS): Promise<void> {
  return Promise.all([...openFields].filter(f => f.focused()).map(f => f.finish(wait))).then(() => {});
}
