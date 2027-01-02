import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { KEPT_PAID_LINE, NONE_YET_LINE, NOT_CHARGED_LABEL, NOT_CHECKED_LINE, NOT_SHOWN_LINE, UNKNOWN_LINE, afterFailure, quietFailure, type Standing } from '../../../src/purchases/outcome';
import { haptics } from '../../../src/haptics';
import { noteSale, openSale } from '../../../src/purchases/openSale';
import { useCallback, useState } from 'react';
import { Linking, Text } from 'react-native';
import { Button, Row, Screen, Sheet } from '../../../src/ui';
import { type } from '../../../src/theme';
import { PRIVACY_URL, TERMS_URL } from '../../../src/more';
import { HONEST_LIMIT } from '../../../src/copy';
import { PREVIEW_ENABLED } from '../../../src/previewSamples';
import { NO_SUBSCRIPTION_LINE, BUNDLE_LINE, KIT_OFFERS, KIT_ORDER, PRODUCTS, upgradeLine, TRACKING_LINE, bundleFilesLine, bundleWebsiteKits, offerTitle, productName, productRoute } from '../../../src/offers';
import { COMPLETE_BUNDLE, KIT_SALES_ENABLED, isUpgrade, upgradeFor } from '../../../src/kit';
import { offersFor, otherKits, ownedKitIds, NO_OWNERSHIP, type BundleOwnership } from '../../../src/purchases/bundleOffers';
import { bundleAccount, type BundlePrice } from '../../../src/purchases/bundleAccount';
import { storePrices } from '../../../src/purchases/prices';
import { restoreBundle } from '../../../src/purchases/bundleDelivery';
import { bundleFile, installBundle, shareBundle } from '../../../src/purchases/bundleFiles';
export default function Bundle() {
  const { kit } = useLocalSearchParams<{ kit?: string }>();
  const requested = PRODUCTS.find(p => p.params.kit === kit)?.productId ?? 'credit';
  const [ownership, setOwnership] = useState<BundleOwnership>(NO_OWNERSHIP);
  const [prices, setPrices] = useState<BundlePrice[]>([]);
  const [mock, setMock] = useState(false);
  const [preview, setPreview] = useState(false);
  const [local, setLocal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const [standing, setStanding] = useState<Standing>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    setReady(false);
    (async () => {
      const localFile = await bundleFile();
      if (active) setLocal(!!localFile);
      const account = await bundleAccount();
      const held = await openSale(COMPLETE_BUNDLE.productId);
      const [owned, products] = await Promise.all([account.ownership(), storePrices()]);
      if (active) { setOwnership(owned); setPrices(Object.entries(products).map(([id, price]) => ({ id, price }))); setMock(account.mock); setPreview(!!account.preview); setReady(true); }
      if (!!localFile || owned.bundle) await settle(null);
      else if (held && active) { setStanding(current => current ?? 'hold'); setMessage(current => current || held); }
    })().catch(() => { if (active) setMessage('The store could not be loaded. Your saved documents are still available. Try Restore again when online.'); });
    return () => { active = false; };
  }, []));
  const all = { creditKit: true, explanationKit: true, bundle: true };
  const owned = local || ownership.bundle;
  const offers = offersFor(local ? all : ownership, requested);
  const selected = offers.find(id => id === COMPLETE_BUNDLE.productId || isUpgrade(id));
  const mine = local ? [] : ownedKitIds(ownership);
  const paid = upgradeFor(mine)?.paid ?? 0;
  const price = prices.find(p => p.id === selected)?.price;
  // Every kit is named here, whichever screen she came from, so none looks like the only one.
  // A kit she could not add without passing the bundle price is left to the upgrade.
  const kits = otherKits(local ? all : ownership, KIT_ORDER).filter(id => offersFor(ownership, id).includes(id));
  const canBuy = (KIT_SALES_ENABLED && !mock) || preview;
  const recorded = !local && !preview && (standing === 'paid' || ownership.bundle);
  const settle = (line: string | null) => noteSale(COMPLETE_BUNDLE.productId, line).catch(() => {});
  // Never a trap: a buyer who has checked and was not charged can ask for the buy button again.
  async function unhold() {
    if (busy) return;
    try { await noteSale(COMPLETE_BUNDLE.productId, null); setStanding(null); setMessage(''); } catch { setMessage(NOT_CHECKED_LINE); }
  }
  async function act(action: 'buy' | 'restore' | 'deliver') {
    if (busy || (action === 'buy' && (owned || standing || !selected))) return;
    setBusy(true); setMessage('');
    let bought = false;
    try {
      const account = await bundleAccount();
      if (action === 'buy') { await noteSale(COMPLETE_BUNDLE.productId, UNKNOWN_LINE); await account.buy(selected!); bought = true; }
      if (account.preview) {
        const now = await account.ownership();
        await settle(null);
        setOwnership(now);
        setMessage(now.bundle ? 'Preview: every kit is open for this visit. Nothing was charged.' : 'This is a preview, so there are no purchases to restore here.');
        return;
      }
      // Straight after a purchase the store has already confirmed it; its own Restore is not run again.
      // A download retry reads her purchases fresh.
      const restored = await restoreBundle(action === 'restore' ? account : { restore: action === 'buy' ? account.ownership : account.refresh, userId: account.userId }, installBundle);
      setOwnership(await account.ownership()); setLocal(!!await bundleFile());
      const waiting = !restored && (bought || standing === 'paid' || (action === 'deliver' && ownership.bundle));
      await settle(waiting ? KEPT_PAID_LINE : null);
      setStanding(waiting ? 'paid' : null);
      if (action !== 'restore') (restored ? haptics.success : haptics.error)();
      setMessage(waiting ? NOT_SHOWN_LINE : restored ? 'Both kits and your documents are saved on this device. Use Save or share to open the ZIP in Files.' : standing === 'hold' ? NONE_YET_LINE : 'No bundle purchase was found. A previous kit purchase is restored from its kit screen.');
    } catch (error) {
      console.warn('Bundle purchase or restore failed', error instanceof Error ? error.message : '');
      const told = await afterFailure(error, { buying: action === 'buy', confirmed: bought || standing === 'paid' || ownership.bundle, before: standing,
        owns: async () => (await (await bundleAccount()).refresh()).bundle });
      if (action === 'buy') await settle(told.standing === 'hold' ? told.line : told.standing === 'paid' ? KEPT_PAID_LINE : null);
      setStanding(told.standing);
      setMessage(told.line);
      if (action !== 'restore' && !quietFailure(told.line)) haptics.error();
    } finally { setBusy(false); }
  }
  return <Screen route="/letters/bundle" label="Complete ApprovalPrep Bundle" title={owned ? 'Your Complete Bundle' : `${BUNDLE_LINE}`}>
    <Text style={type.body}>Every kit, one payment: both letter kits to fill in here, and all {bundleWebsiteKits().length} kits as files to keep. You send each letter yourself.</Text>
    {/* The price and the buy button come first: on a small phone they were under the fold. */}
    {message ? <Text accessibilityRole="alert" style={type.sub}>{message}</Text> : null}
    {local ? <Button primary label="Save or share documents ›" onPress={() => { void shareBundle().catch(() => setMessage('The documents could not be shared. Try Restore to download them again.')); }} /> : null}
    {/* In the preview the bundle's files are opened kit by kit, from each kit's own screen. */}
    {preview && ownership.bundle ? PRODUCTS.filter(p => p.productId !== COMPLETE_BUNDLE.productId).map(p => <Row key={p.sku} title={`${p.name}: your files ›`} sub="Open the PDF guide and the Word file" onPress={() => router.push({ pathname: productRoute(p.productId).pathname, params: p.params })} />) : null}
    {recorded ? <>
      <Button primary disabled={busy} label={busy ? 'Downloading…' : 'Try the download again'} onPress={() => void act('deliver')} />
      <Text style={type.sub}>You have already bought this. Do not buy it again.</Text>
    </> : null}
    {selected && !owned && !recorded ? <>
      <Button primary disabled={busy || standing === 'hold' || !ready || !price || !canBuy} label={!price ? 'Store price unavailable' : isUpgrade(selected) ? upgradeLine(KIT_ORDER.length - mine.length, price, paid) : `Get the bundle, ${price} once`} onPress={() => void act('buy')} />
      <Text style={type.sub}>{NO_SUBSCRIPTION_LINE}</Text>
      {standing === 'hold' && message !== KEPT_PAID_LINE ? <Button quiet disabled={busy} label={NOT_CHARGED_LABEL} onPress={() => void unhold()} /> : null}
      {preview ? <Text testID="buying-pretend" style={type.sub}>This is a preview: buying here is pretend, nothing is charged, and it lasts until you close the page.</Text>
        : canBuy ? null : <Text testID="buying-off" style={type.sub}>{PREVIEW_ENABLED ? 'This is a preview, so buying is switched off and the button above does nothing. The price is shown so you can see it.' : 'Buying is not available right now.'}</Text>}
    </> : null}
    <Sheet>
      <Text style={type.subhead}>The two letter kits, to use in this app</Text>
      {KIT_OFFERS.map(kit => <Text key={kit.id} style={type.body}>{kit.name}: {kit.letters.length} letters</Text>)}
      <Text style={type.body}>{TRACKING_LINE}</Text>
    </Sheet>
    <Sheet>
      <Text style={type.subhead}>{bundleFilesLine()}</Text>
      {bundleWebsiteKits().map(name => <Text key={name} style={type.body}>{name}</Text>)}
      <Text style={type.sub}>These files open in Files or Word, not inside this app.</Text>
    </Sheet>
    <Text style={type.sub}>{HONEST_LIMIT}</Text>
    {kits.length ? <Text style={type.sub}>Other options</Text> : null}
    {kits.map(id => <Row key={id} title={offerTitle(productName(id), prices.find(p => p.id === id)?.price)} sub={PRODUCTS.find(p => p.productId === id)?.what} onPress={() => router.push(productRoute(id))} />)}
    <Button quiet label={busy ? 'Checking…' : 'Restore purchase'} disabled={busy} onPress={() => void act('restore')} />
    <Button quiet label="Terms ›" onPress={() => void Linking.openURL(TERMS_URL)} />
    <Button quiet label="Privacy ›" onPress={() => void Linking.openURL(PRIVACY_URL)} />
  </Screen>;
}
