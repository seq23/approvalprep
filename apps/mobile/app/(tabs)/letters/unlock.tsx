import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { KEPT_PAID_LINE, NONE_YET_LINE, NOT_CHARGED_LABEL, NOT_CHECKED_LINE, NOT_SHOWN_LINE, UNKNOWN_LINE, afterFailure, quietFailure, type Standing } from '../../../src/purchases/outcome';
import { haptics } from '../../../src/haptics';
import { noteSale, openSale } from '../../../src/purchases/openSale';
import { useCallback, useState } from 'react';
import { Linking, Text } from 'react-native';
import { Button, Row, Screen, Sheet } from '../../../src/ui';
import { UnderwriterGuide } from '../../../src/MortgageMoment';
import { CREDIT_REPAIR_DEFENSE_LABEL, CREDIT_REPAIR_DEFENSE_URL, PRIVACY_URL, TERMS_URL } from '../../../src/more';
import { type } from '../../../src/theme';
import { HONEST_LIMIT, REQUEST_LINE } from '../../../src/copy';
import { PREVIEW_ENABLED } from '../../../src/previewSamples';
import { NO_SUBSCRIPTION_LINE, NOT_LEGAL_ADVICE_LINE, TRACKING_LINE, kitOfferFor, websiteDifference, productName, productRoute, BUNDLE_LINE, KIT_ORDER, upgradeLine, siteSkuFor } from '../../../src/offers';
import { KitFiles } from '../../../src/KitFiles';
import { KIT, EXPLANATION_KIT, COMPLETE_BUNDLE, KIT_SALES_ENABLED, isUpgrade, upgradeFor } from '../../../src/kit';
import { LETTERS, EXPLANATION_LETTERS } from '../../../src/letters';
import { KIT_ID, EXPLANATION_KIT_ID, loadDeliveredKit, saveDeliveredKit } from '../../../src/kitTemplates';
import { purchases } from '../../../src/purchases';
import { buyKit, type Entitlement, type Product } from '../../../src/purchases/provider';
import { restoreKit } from '../../../src/purchases/delivery';
import { bundleAccount } from '../../../src/purchases/bundleAccount';
import { bundleFile, installBundle } from '../../../src/purchases/bundleFiles';
import { restoreBundle } from '../../../src/purchases/bundleDelivery';
import { offersFor, ownedKitIds, ownsKit, NO_OWNERSHIP, type BundleOwnership } from '../../../src/purchases/bundleOffers';
export default function Unlock() {
  // letter: the locked letter she tapped; once the kit is hers, that letter opens (finding #13).
  const { kit, letter, from } = useLocalSearchParams<{ kit?: string; letter?: string; from?: string }>();
  const wanted = [...LETTERS, ...EXPLANATION_LETTERS].find(l => l.kind === letter && l.access === 'kit') ?? null;
  // The letter takes this screen's place, so it keeps the tab she came from.
  const openWanted = () => { if (wanted) router.replace({ pathname: '/letters/[kind]', params: { kind: wanted.kind, ...(from ? { from } : {}) } }); };
  const explanation = kit === EXPLANATION_KIT_ID;
  const kitId = explanation ? EXPLANATION_KIT_ID : KIT_ID;
  const offer = explanation ? EXPLANATION_KIT : KIT;
  const kitName = explanation ? 'Letter of Explanation Kit' : 'Credit Letter Kit';
  const [revision, setRevision] = useState(0);
  const [ownership, setOwnership] = useState<BundleOwnership>(NO_OWNERSHIP);
  const [prices, setPrices] = useState<{ id: string; price: string }[]>([]);
  const [product, setProduct] = useState<Product | null>(null);
  const [mock, setMock] = useState(false);
  const [preview, setPreview] = useState(false);
  const [owned, setOwned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [standing, setStanding] = useState<Standing>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      const [credit, explanationKit, file] = await Promise.all([loadDeliveredKit(KIT_ID), loadDeliveredKit(EXPLANATION_KIT_ID), bundleFile()]);
      const kit = explanation ? explanationKit : credit;
      const local = { creditKit: !!credit, explanationKit: !!explanationKit, bundle: !!file };
      if (active) setOwnership(local);
      const held = await openSale(offer.productId);
      if (!active) return;
      setOwned(!!kit);
      if (kit) setProduct(null);
      const provider = await purchases();
      const account = await bundleAccount();
      const [products, bundlePrices, remote] = await Promise.all([provider.products(), account.products(), account.ownership()]);
      if (active) { setOwnership({ creditKit: local.creditKit || remote.creditKit, explanationKit: local.explanationKit || remote.explanationKit, bundle: local.bundle || remote.bundle }); setPrices([...products, ...bundlePrices]); setProduct(products.find(p => p.id === offer.productId) ?? null); setMock(provider.mode !== 'store'); setPreview(provider.mode === 'preview'); }
      if (!!kit || local.bundle || (explanation ? remote.explanationKit : remote.creditKit)) await settle(null);
      else if (held && active) { setStanding(current => current ?? 'hold'); setMessage(current => current || held); }
    })().catch(() => { if (active) setMessage(current => current || 'The store could not be loaded. Try Restore purchase again.'); });
    return () => { active = false; };
  }, [kitId, offer.productId, revision]));
  // The store or our records already say this kit is hers: it is never sold to her again.
  const storeOwns = explanation ? ownership.explanationKit : ownership.creditKit;
  const settle = (line: string | null) => noteSale(offer.productId, line).catch(() => {});
  // Never a trap: a buyer who has checked and was not charged can ask for the buy button again.
  async function unhold() {
    if (busy) return;
    try { await noteSale(offer.productId, null); setStanding(null); setMessage(''); } catch { setMessage(NOT_CHECKED_LINE); }
  }
  async function act(action: 'buy' | 'restore' | 'deliver') {
    if (busy || (action === 'buy' && (owned || storeOwns || standing))) return;
    setBusy(true); setMessage('');
    let bought: Entitlement | undefined;
    try {
      const provider = await purchases();
      if (action === 'buy') { await noteSale(offer.productId, UNKNOWN_LINE); bought = await buyKit(provider, offer.productId); }
      if (provider.mode === 'preview') {
        // A pretend purchase: the kit opens for this visit only; nothing is fetched or charged.
        const has = !!await loadDeliveredKit(kitId);
        await settle(null);
        setOwned(has);
        setMessage(has ? 'Preview: this kit is open for this visit. Nothing was charged.' : 'This is a preview, so there are no purchases to restore here.');
        if (has && bought) openWanted();
        return;
      }
      // A download retry reads her purchases fresh: no new sale and no store Restore.
      const account = action === 'deliver' ? await bundleAccount() : null;
      const record = bought ?? (account ? await account.refresh() : await provider.restore());
      // A bundle buyer who lands here from a locked letter gets her kits through the bundle door.
      const restored = await restoreKit(provider, saveDeliveredKit, record)
        || (!bought && await restoreBundle(account ? { restore: account.refresh, userId: account.userId } : await bundleAccount(), installBundle));
      const has = !!await loadDeliveredKit(kitId);
      setOwned(has);
      const waiting = !has && (!!bought || standing === 'paid' || (action === 'deliver' && storeOwns));
      await settle(waiting ? KEPT_PAID_LINE : null);
      setStanding(waiting ? 'paid' : null);
      setMessage(waiting ? NOT_SHOWN_LINE : restored ? 'Your kit is saved on this device and ready offline.' : standing === 'hold' ? NONE_YET_LINE : 'No letter kit purchase was found for this store account.');
      if (action !== 'restore') (has ? haptics.success : haptics.error)();
      if (has && bought) openWanted();
    } catch (error) {
      console.warn('Kit purchase or restore failed', error instanceof Error ? error.message : '');
      const has = !!await loadDeliveredKit(kitId);
      setOwned(has);
      const told = await afterFailure(error, { buying: action === 'buy', confirmed: !!bought || standing === 'paid' || storeOwns, before: standing,
        owns: async () => ownsKit(await (await bundleAccount()).refresh(), offer.productId) });
      if (action === 'buy') await settle(has ? null : told.standing === 'hold' ? told.line : told.standing === 'paid' ? KEPT_PAID_LINE : null);
      setStanding(has ? null : told.standing);
      setMessage(told.line);
      if (action !== 'restore' && !quietFailure(told.line)) haptics.error();
    } finally { setBusy(false); setRevision(value => value + 1); }
  }
  const offers = offersFor(ownership, explanation ? 'explanation' : 'credit');
  const option = (id: (typeof offers)[number]) => {
    const route = productRoute(id);
    const everything = route.pathname === '/letters/bundle';
    return <Row key={id} title={productName(id)}
      sub={isUpgrade(id) ? upgradeLine(KIT_ORDER.length - ownedKitIds(ownership).length, prices.find(p => p.id === id)?.price || 'the store price', upgradeFor(ownedKitIds(ownership))?.paid ?? 0)
        : everything ? `${BUNDLE_LINE} · ${prices.find(p => p.id === id)?.price || 'Store price unavailable'}` : `Self-help letter templates · ${prices.find(p => p.id === id)?.price || 'Store price unavailable'} · paid once`}
      onPress={() => router.push(everything ? { pathname: '/letters/bundle', params: { kit: kitId } } : { pathname: route.pathname, params: route.params })} />;
  };
  const canBuy = (KIT_SALES_ENABLED && !mock) || preview;
  const recorded = !owned && !preview && (standing === 'paid' || storeOwns);
  const other = kitOfferFor(explanation ? KIT_ID : EXPLANATION_KIT_ID);
  return <Screen route="/letters/unlock" label={kitName} title={owned ? 'Your kit is on this device' : recorded ? 'Your kit is ready to download' : explanation ? 'Asked to explain? 9 letters, paid once' : 'Four more letters, paid once'}>
    <Text style={type.body}>{explanation ? 'Late payment, gap in income or work, past address, rental problem: answer the questions and your explanation is written, ready to print and send. Pay once for all nine, as often as you need them.' : 'Collector contacted you? Their notice gives you 30 days to ask for proof in writing. This kit writes that letter, plus goodwill, settlement-terms and follow-up letters. Pay once, use them as often as you need.'}</Text>
    {explanation ? null : <Text style={type.body}>Skip the monthly credit repair fee: pay once and send the letters yourself. ApprovalPrep is not a credit repair company.</Text>}
    {offers[0] === COMPLETE_BUNDLE.productId ? option(offers[0]) : null}
    {message ? <Text accessibilityRole="alert" style={type.sub}>{message}</Text> : null}
    {owned ? <>
      <Button primary label={wanted ? `Write the ${wanted.name.charAt(0).toLowerCase()}${wanted.name.slice(1)} ›` : 'Write a kit letter ›'} onPress={() => wanted ? openWanted() : router.replace('/letters')} />
      <KitFiles sku={siteSkuFor(offer.productId)!} productId={offer.productId} name={kitName} />
    </> : recorded ? <>
      <Button primary disabled={busy} label={busy ? 'Downloading…' : 'Try the download again'} onPress={() => void act('deliver')} />
      <Text style={type.sub}>You have already bought this kit. Do not buy it again.</Text>
    </> : <>
      <Button primary disabled={busy || standing === 'hold' || !canBuy || !product || !offers.includes(offer.productId)} label={product ? `Get this kit, ${product.price} once` : 'Store price unavailable'} onPress={() => void act('buy')} />
      <Text style={type.sub}>{NO_SUBSCRIPTION_LINE}</Text>
      <Text style={type.sub}>{NOT_LEGAL_ADVICE_LINE}</Text>
      {standing === 'hold' && message !== KEPT_PAID_LINE ? <Button quiet disabled={busy} label={NOT_CHARGED_LABEL} onPress={() => void unhold()} /> : null}
      {preview ? <Text testID="buying-pretend" style={type.sub}>This is a preview: buying here is pretend, nothing is charged, and it lasts until you close the page.</Text>
        : canBuy ? null : <Text testID="buying-off" style={type.sub}>{PREVIEW_ENABLED ? 'This is a preview, so buying is switched off and the button above does nothing. The price is shown so you can see it.' : 'Buying is not available right now.'}</Text>}
      <Button quiet label={`${CREDIT_REPAIR_DEFENSE_LABEL} ›`} onPress={() => void Linking.openURL(CREDIT_REPAIR_DEFENSE_URL)} />
    </>}
    <Button quiet label={busy ? 'Checking…' : 'Restore purchase'} disabled={busy} onPress={() => void act('restore')} />
    <Sheet>{(explanation ? EXPLANATION_LETTERS : LETTERS.filter(l => l.access === 'kit')).map(l => <Text key={l.kind} style={type.body}>{l.name}</Text>)}<Text style={type.body}>{TRACKING_LINE}</Text></Sheet>
    <Text style={type.sub}>{explanation ? REQUEST_LINE : HONEST_LIMIT}</Text>
    {explanation ? <UnderwriterGuide open={owned} caution={false} /> : null}
    <Text style={type.sub}>{websiteDifference(kitId)}</Text>
    {offers.some(id => id !== offer.productId && id !== COMPLETE_BUNDLE.productId) ? <Text style={type.sub}>Other options</Text> : null}
    {offers.filter(id => id !== offer.productId && id !== COMPLETE_BUNDLE.productId).map(option)}
    {/* The other kit is named here too, so neither kit looks like the only one. */}
    {ownership.bundle || (explanation ? ownership.creditKit : ownership.explanationKit) ? null : <Text style={type.sub}>{`Also here: the ${other.name}, ${other.what}. It comes in the bundle too.`}</Text>}
    <Button quiet label="Terms ›" onPress={() => void Linking.openURL(TERMS_URL)} />
    <Button quiet label="Privacy ›" onPress={() => void Linking.openURL(PRIVACY_URL)} />
  </Screen>;
}
