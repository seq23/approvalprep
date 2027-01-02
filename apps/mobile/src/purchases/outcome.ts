// What a buyer is told after money may have moved. Decided by WHERE it stopped (before the store
// sale, at it, or after it) and by the store SDK's own error code, never by words in a message.
// Codes: PURCHASES_ERROR_CODE in react-native-purchases; meanings:
// https://www.revenuecat.com/docs/test-and-launch/errors
// Two rules: "you do not need to buy it again" only when the store or our server confirmed she paid,
// and anything we cannot confirm says check first, never "try again".
import { CANCELLED_LINE, purchaseCancelled } from './provider';

/** 'atStore': the store's own sale call threw. 'owned': it failed after her purchase was confirmed. */
export type Mark = 'atStore' | 'owned';
export async function marked<T>(mark: Mark, work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) {
    if (error && typeof error === 'object') (error as Record<string, unknown>)[mark] = true;
    throw error;
  }
}
export const hasMark = (error: unknown, mark: Mark): boolean => !!error && typeof error === 'object' && (error as Record<string, unknown>)[mark] === true;

export const NOT_STARTED_LINE = 'The purchase did not start, so nothing was charged. You can try again.';
export const REFUSED_LINE = 'The store did not accept the payment, so nothing was charged. Check the payment method on your store account, then try again.';
export const PENDING_LINE = 'Your payment is waiting for approval (Ask to Buy, or a payment the store is still checking). Nothing opens until it is approved. Do not buy it again while it waits. Once it is approved, tap Restore purchase.';
export const UNKNOWN_LINE = 'We could not confirm whether you were charged. Do not buy it again yet. Check your store purchase history, then tap Restore purchase.';
export const ALREADY_LINE = 'The store says this account already has this purchase. Do not buy it again. Tap Restore purchase.';
export const PAID_LINE = 'Your payment went through, but the download did not finish. Tap the download button to try again. You do not need to buy it again.';
export const NOT_SHOWN_LINE = 'Your payment went through, but the purchase has not shown up yet. Wait a minute, then tap the download button. Do not buy it again.';
// Said after the app was closed on a sale that was confirmed paid but never downloaded.
export const KEPT_PAID_LINE = 'Your payment went through, but your kit has not arrived on this device yet. Tap Restore purchase. Do not buy it again.';
export const ON_RECORD_LINE = 'Your purchase is on record, but the download did not finish. Try again when you are online. You do not need to buy it again.';
export const NOT_CHECKED_LINE = 'We could not check your purchase. Try Restore purchase again when you are online.';
// The way out of a hold for a buyer who has checked: a saved hold must never lock a non-buyer out.
export const NOT_CHARGED_LABEL = 'I was not charged. Show the buy button again';
// Restore answered and found nothing, after a sale we could not confirm or one still pending.
export const NONE_YET_LINE = 'No purchase was found yet. If your store history shows a charge, or an approval is still waiting, do not buy it again: tap Restore purchase later.';

/** null: she may buy. 'hold': she must check first. 'paid': never sell it again, retry the download. */
export type Standing = null | 'hold' | 'paid';
export interface Told { standing: Standing; line: string }
export interface Attempt {
  /** She tapped a buy button, as against Restore or a download retry. */
  buying: boolean;
  /** The store sale completed, or the store or our server already confirmed this purchase. */
  confirmed: boolean;
  /** What the screen was already holding. A Restore that fails answers nothing, so a hold stays. */
  before?: Standing;
  /** A fresh read of her purchases, asked only when the sale's own answer cannot be trusted. */
  owns(): Promise<boolean>;
}
// PURCHASE_NOT_ALLOWED, PURCHASE_INVALID, PRODUCT_NOT_AVAILABLE: the store never took the money.
const REFUSED = ['3', '4', '5'];
const PENDING = '20';
// PRODUCT_ALREADY_PURCHASED, RECEIPT_ALREADY_IN_USE.
const ALREADY = ['6', '7'];

/** She closed the store sheet, or a payment waits for approval: nothing went wrong, so no error buzz. */
export const quietFailure = (line: string) => line === CANCELLED_LINE || line === PENDING_LINE;

export async function afterFailure(error: unknown, attempt: Attempt): Promise<Told> {
  const message = error instanceof Error ? error.message : '';
  const paid = attempt.confirmed || hasMark(error, 'owned') || message === 'KIT_RESTORE_PARTIAL';
  if (message === 'REVENUECAT_SECRET_MISSING') return { standing: paid ? 'paid' : null, line: 'Kit downloads are not available yet. Your purchase can be restored when downloads are ready.' };
  if (paid) return { standing: 'paid', line: attempt.buying ? PAID_LINE : ON_RECORD_LINE };
  // A Restore or retry that failed answers nothing: never "nothing was charged", and a hold stays.
  if (!attempt.buying) return { standing: attempt.before ?? null, line: NOT_CHECKED_LINE };
  if (purchaseCancelled(error)) return { standing: null, line: CANCELLED_LINE };
  if (message === 'STORE_ACCOUNTS_NOT_READY') return { standing: null, line: 'Purchases are not available yet.' };
  if (message === 'REVENUECAT_KEY_MISSING') return { standing: null, line: 'Purchases are not available in this preview.' };
  if (message === 'NATIVE_DOWNLOAD_REQUIRED') return { standing: null, line: 'Document downloads are available in the phone app. This preview cannot make purchases.' };
  if (!hasMark(error, 'atStore')) return { standing: null, line: NOT_STARTED_LINE };
  const code = String((error as { code?: unknown }).code ?? '');
  if (code === PENDING) return { standing: 'hold', line: PENDING_LINE };
  if (REFUSED.includes(code)) return { standing: null, line: REFUSED_LINE };
  // Anything else at the store may have charged her. A check that fails is not "not bought".
  if (await attempt.owns().catch(() => false)) return { standing: 'paid', line: PAID_LINE };
  return { standing: 'hold', line: ALREADY.includes(code) ? ALREADY_LINE : UNKNOWN_LINE };
}
