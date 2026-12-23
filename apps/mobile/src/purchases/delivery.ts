import type { Entitlement, PurchasesProvider } from './provider';
import { KIT_ID, EXPLANATION_KIT_ID, kindsForKit, parseKitTemplates, type KitTemplates } from '../kitTemplates';
import { SERVER_LIMIT_MS, within } from './timed';
import { marked } from './outcome';
const ORIGIN = 'https://approvalprep.com';
// No answers or letter text ever leave the phone. Only RevenueCat's anonymous ID is sent.
// `bought` is what the store just confirmed for a purchase made a moment ago: the store's own
// Restore is not run again on top of it (on iPhone that can ask her to sign in a second time).
export async function restoreKit(provider: PurchasesProvider, save: (kit: KitTemplates) => Promise<boolean>, bought?: Entitlement, limit = SERVER_LIMIT_MS): Promise<boolean> {
  const owned = bought ?? await provider.restore();
  let restored = false;
  const failures: unknown[] = [];
  for (const kitId of [KIT_ID, EXPLANATION_KIT_ID] as const) {
    if (!(kitId === KIT_ID ? owned.creditKit : owned.explanationKit)) continue;
    try {
      await marked('owned', async () => {
        const token = await provider.userId();
        const result = await within(limit, async signal => {
          const response = await fetch(`${ORIGIN}/api/app-unlock?kit=${kitId}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal });
          const data = await response.json();
          if (!response.ok) throw Error(data.stop || 'KIT_DOWNLOAD_UNAVAILABLE');
          return data;
        });
        const url = new URL(result.url);
        if (url.origin !== ORIGIN || url.pathname !== '/api/app-kit-file') throw Error('KIT_DOWNLOAD_UNAVAILABLE');
        const kit = parseKitTemplates(await within(limit, async signal => {
          const file = await fetch(url.href, { signal });
          if (!file.ok) throw Error('KIT_DOWNLOAD_UNAVAILABLE');
          return file.json();
        }));
        if (!kit || kit.kit !== kitId || kindsForKit(kitId).some(kind => !kit.letters.some(letter => letter.kind === kind)) || !await save(kit)) throw Error('KIT_DOWNLOAD_UNAVAILABLE');
      });
      restored = true;
    } catch (error) { failures.push(error); }
  }
  if (failures.length) {
    if (!restored) throw failures[0];
    throw Error('KIT_RESTORE_PARTIAL');
  }
  return restored;
}
