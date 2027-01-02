import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { KEPT_PAID_LINE, NONE_YET_LINE, NOT_CHARGED_LABEL, NOT_CHECKED_LINE, NOT_SHOWN_LINE, UNKNOWN_LINE, afterFailure, quietFailure, marked, type Standing } from '../../../src/purchases/outcome';
import { haptics } from '../../../src/haptics';
import { noteSale, openSale } from '../../../src/purchases/openSale';
import { useCallback, useState } from 'react';
import { Linking, Text } from 'react-native';
import { Button, Row, Screen, Sheet } from '../../../src/ui';
import { CREDIT_REPAIR_DEFENSE_LABEL, CREDIT_REPAIR_DEFENSE_URL, PRIVACY_URL, TERMS_URL } from '../../../src/more';
import { type } from '../../../src/theme';
import { REQUEST_LINE } from '../../../src/copy';
import { PREVIEW_ENABLED } from '../../../src/previewSamples';
import { NO_SUBSCRIPTION_LINE, FILE_KIT_OFFERS, productName, productRoute, BUNDLE_LINE, KIT_ORDER, upgradeLine } from '../../../src/offers';
import { COMPLETE_BUNDLE, KIT_SALES_ENABLED, isUpgrade, upgradeFor } from '../../../src/kit';
import { KitFiles } from '../../../src/KitFiles';
import { bundleAccount, type BundlePrice } from '../../../src/purchases/bundleAccount';
import { storePrices } from '../../../src/purchases/prices';
import { downloadKitFiles, kitFilesOnPhone } from '../../../src/purchases/kitFiles';
import { NO_OWNERSHIP, offersFor, ownedKitIds, ownsKit, type BundleOwnership } from '../../../src/purchases/bundleOffers';
// One of the five website kits the app sells as files (her ruling 13 Nov 2026, "Exact mirror"):
// the same PDF guide and Word file the website delivers, paid once. Pattern (g), like the kit screen.
export default function Files() {
  const { kit } = useLocalSearchParams<{ kit?: string }>();
  const offer = FILE_KIT_OFFERS.find(o => o.id === kit) ?? FILE_KIT_OFFERS[0];
  const [ownership, setOwnership] = useState<BundleOwnership>(NO_OWNERSHIP);
  const [prices, setPrices] = useState<BundlePrice[]>([]);
  const [mock, setMock] = useState(false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [standing, setStanding] = useState<Standing>(null);
  const [revision, setRevision] = useState(0);
  const [onPhone, setOnPhone] = useState(false);
  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      const saved = kitFilesOnPhone(offer.id, offer.productId).then(types => types.length === 2).catch(() => false);
      saved.then(here => { if (active) setOnPhone(here); });
      const account = await bundleAccount();
      const held = await openSale(offer.productId);
      const [owned, found] = await Promise.all([account.ownership(), storePrices()]);
      if (active) { setOwnership(owned); setPrices(Object.entries(found).map(([id, price]) => ({ id, price }))); setMock(account.mock); setPreview(!!account.preview); }
      if (ownsKit(owned, offer.productId) || await saved) await settle(null);
      else if (held && active) { setStanding(current => current ?? 'hold'); setMessage(current => current || held); }
    })().catch(() => { if (active) setMessage(current => current || 'The store could not be loaded. Try Restore purchase again.'); });
    return () => { active = false; };
  }, [offer.productId, revision]));
  // Files already on this phone (from a website order, or an earlier download) are hers too.
  const owned = ownsKit(ownership, offer.productId) || onPhone;
  const offers = offersFor(ownership, offer.productId);
  const price = prices.find(p => p.id === offer.productId)?.price;
  const canBuy = (KIT_SALES_ENABLED && !mock) || preview;
  const recorded = !owned && !preview && standing === 'paid';
  const settle = (line: string | null) => noteSale(offer.productId, line).catch(() => {});
  // Never a trap: a buyer who has checked and was not charged can ask for the buy button again.
  async function unhold() {
    if (busy) return;
    try { await noteSale(offer.productId, null); setStanding(null); setMessage(''); } catch { setMessage(NOT_CHECKED_LINE); }
  }
  async function act(action: 'buy' | 'restore' | 'deliver') {
    if (busy || (action === 'buy' && (owned || standing))) return;
    setBusy(true); setMessage('');
    let bought = false;
    try {
      const account = await bundleAccount();
      if (action === 'buy') { await noteSale(offer.productId, UNKNOWN_LINE); await account.buy(offer.productId); bought = true; }
      if (account.preview) {
        const now = await account.ownership();
        await settle(null);
        setOwnership(now);
        setMessage(ownsKit(now, offer.productId) ? 'Preview: this kit is open for this visit. Nothing was charged.' : 'This is a preview, so there are no purchases to restore here.');
        return;
      }
      // Straight after a purchase the store has already confirmed it; its own Restore is not run again.
      // A download retry reads her purchases fresh.
      const now = action === 'buy' ? await account.ownership() : action === 'deliver' ? await account.refresh() : await account.restore();
      setOwnership(now);
      if (!ownsKit(now, offer.productId)) {
        const waiting = bought || standing === 'paid';
        await settle(waiting ? KEPT_PAID_LINE : null);
        setStanding(waiting ? 'paid' : null);
        if (action !== 'restore') haptics.error();
        setMessage(waiting ? NOT_SHOWN_LINE : standing === 'hold' ? NONE_YET_LINE : 'No purchase of this kit was found for this store account.');
        return;
      }
      await marked('owned', () => downloadKitFiles(offer.id, account));
      await settle(null);
      setStanding(null);
      setMessage('Both files are saved on this device.');
      if (action !== 'restore') haptics.success();
    } catch (error) {
      console.warn('Kit files failed', error instanceof Error ? error.message : '');
      const told = await afterFailure(error, { buying: action === 'buy', confirmed: bought || standing === 'paid' || ownsKit(ownership, offer.productId), before: standing,
        owns: async () => ownsKit(await (await bundleAccount()).refresh(), offer.productId) });
      if (action === 'buy') await settle(told.standing === 'hold' ? told.line : told.standing === 'paid' ? KEPT_PAID_LINE : null);
      setStanding(told.standing);
      setMessage(told.line);
      if (action !== 'restore' && !quietFailure(told.line)) haptics.error();
    } finally { setBusy(false); setRevision(value => value + 1); }
  }
  const option = (id: string) => {
    const route = productRoute(id);
    return <Row key={id} title={productName(id)} sub={isUpgrade(id) ? upgradeLine(KIT_ORDER.length - ownedKitIds(ownership).length, prices.find(p => p.id === id)?.price || 'the store price', upgradeFor(ownedKitIds(ownership))?.paid ?? 0)
      : route.pathname === '/letters/bundle' ? `${BUNDLE_LINE} · ${prices.find(p => p.id === id)?.price || 'Store price unavailable'}` : `Self-help templates · ${prices.find(p => p.id === id)?.price || 'Store price unavailable'} · paid once`}
      onPress={() => router.push(route.pathname === '/letters/bundle' ? '/letters/bundle' : { pathname: route.pathname, params: route.params })} />;
  };
  return <Screen route="/letters/files" label={offer.name} title={onPhone ? 'Your kit is on this device' : owned || recorded ? 'Your kit is ready to download' : `${offer.documentNames.length} documents, paid once`}>
    <Text style={type.body}>Download right away: an editable Word file with these {offer.documentNames.length} documents, plus a PDF guide. Type in your true facts and send each one yourself.</Text>
    {offers[0] === COMPLETE_BUNDLE.productId ? option(offers[0]) : null}
    {message ? <Text accessibilityRole="alert" style={type.sub}>{message}</Text> : null}
    {owned ? <KitFiles key={revision} primary sku={offer.id} productId={offer.productId} name={offer.name} onSaved={() => setOnPhone(true)} /> : recorded ? <>
      <Button primary disabled={busy} label={busy ? 'Downloading…' : 'Try the download again'} onPress={() => void act('deliver')} />
      <Text style={type.sub}>You have already bought this kit. Do not buy it again.</Text>
    </> : <>
      <Button primary disabled={busy || standing === 'hold' || !canBuy || !price || !offers.includes(offer.productId)} label={price ? `Get this kit, ${price} once` : 'Store price unavailable'} onPress={() => void act('buy')} />
      <Text style={type.sub}>{NO_SUBSCRIPTION_LINE}</Text>
      {standing === 'hold' && message !== KEPT_PAID_LINE ? <Button quiet disabled={busy} label={NOT_CHARGED_LABEL} onPress={() => void unhold()} /> : null}
      {preview ? <Text testID="buying-pretend" style={type.sub}>This is a preview: buying here is pretend, nothing is charged, and it lasts until you close the page.</Text>
        : canBuy ? null : <Text testID="buying-off" style={type.sub}>{PREVIEW_ENABLED ? 'This is a preview, so buying is switched off and the button above does nothing. The price is shown so you can see it.' : 'Buying is not available right now.'}</Text>}
      <Button quiet label={`${CREDIT_REPAIR_DEFENSE_LABEL} ›`} onPress={() => void Linking.openURL(CREDIT_REPAIR_DEFENSE_URL)} />
    </>}
    <Button quiet label={busy ? 'Checking…' : 'Restore purchase'} disabled={busy} onPress={() => void act('restore')} />
    <Sheet>{offer.documentNames.map(name => <Text key={name} style={type.body}>{name}</Text>)}</Sheet>
    <Text style={type.sub}>{REQUEST_LINE}</Text>
    {offers.some(id => id !== offer.productId && id !== COMPLETE_BUNDLE.productId) ? <Text style={type.sub}>Other options</Text> : null}
    {offers.filter(id => id !== offer.productId && id !== COMPLETE_BUNDLE.productId).map(option)}
    <Button quiet label="Terms ›" onPress={() => void Linking.openURL(TERMS_URL)} />
    <Button quiet label="Privacy ›" onPress={() => void Linking.openURL(PRIVACY_URL)} />
  </Screen>;
}
