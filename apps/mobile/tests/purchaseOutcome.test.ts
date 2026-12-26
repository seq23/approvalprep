// What a buyer is told after money may have moved: every outcome through the real screens, the real
// store providers (with the store SDK mocked) and the real download code (with the network hanging).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as kits from '../src/kit';
import * as bundleOffers from '../src/purchases/bundleOffers';
import * as realOffers from '../src/offers';
import * as outcome from '../src/purchases/outcome';
import * as timed from '../src/purchases/timed';
import * as delivery from '../src/purchases/delivery';
import * as bundleDelivery from '../src/purchases/bundleDelivery';
import * as restoreAll from '../src/purchases/restoreAll';
import * as websiteUnlock from '../src/purchases/websiteUnlock';

const BUY_AGAIN_SAFE = /do not need to buy it again|payment went through/i;
const store = (code: string, extra: object = {}) => Object.assign(Error('store said no'), { code, atStore: true }, extra);
const never = async () => false;

test('each purchase outcome is named for what it was', async () => {
  const buy = { buying: true, confirmed: false, owns: never };
  const cases: [string, unknown, outcome.Standing, RegExp][] = [
    ['cancelled', store('1', { userCancelled: true }), null, /cancelled\. Nothing was charged/],
    ['failed before the store', Error('Network request failed'), null, /did not start, so nothing was charged/],
    ['declined or not allowed', store('3'), null, /did not accept the payment, so nothing was charged/],
    ['purchase invalid', store('4'), null, /did not accept the payment/],
    ['product unavailable', store('5'), null, /did not accept the payment/],
    ['pending', store('20'), 'hold', /waiting for approval/],
    ['unknown', store('0'), 'hold', /could not confirm whether you were charged\. Do not buy it again yet/],
    ['store problem', store('2'), 'hold', /could not confirm/],
    ['network at the store', store('10'), 'hold', /could not confirm/],
    ['offline at the store', store('35'), 'hold', /could not confirm/],
    ['a code we do not know', store('999'), 'hold', /could not confirm/],
    ['already bought', store('6'), 'hold', /already has this purchase\. Do not buy it again/],
    ['receipt in use', store('7'), 'hold', /already has this purchase/],
  ];
  for (const [name, error, standing, line] of cases) {
    const told = await outcome.afterFailure(error, buy);
    assert.equal(told.standing, standing, name);
    assert.match(told.line, line, name);
    assert.doesNotMatch(told.line, BUY_AGAIN_SAFE, `${name}: nobody confirmed a charge`);
  }
});

test('an unknown sale is checked first; a check that is down is never read as not bought', async () => {
  const paid = await outcome.afterFailure(store('2'), { buying: true, confirmed: false, owns: async () => true });
  assert.deepEqual(paid, { standing: 'paid', line: outcome.PAID_LINE });
  const down = await outcome.afterFailure(store('2'), { buying: true, confirmed: false, owns: async () => { throw Error('offline'); } });
  assert.deepEqual(down, { standing: 'hold', line: outcome.UNKNOWN_LINE });
});

test('a failed Restore or retry answers nothing: it keeps the hold and never says nothing was charged', async () => {
  for (const error of [Error('Network request failed'), store('1', { userCancelled: true }), Error('STORE_ACCOUNTS_NOT_READY')]) {
    const told = await outcome.afterFailure(error, { buying: false, confirmed: false, before: 'hold', owns: never });
    assert.deepEqual(told, { standing: 'hold', line: outcome.NOT_CHECKED_LINE });
  }
  const record = await outcome.afterFailure(Object.assign(Error('x'), { owned: true }), { buying: false, confirmed: false, owns: never });
  assert.deepEqual(record, { standing: 'paid', line: outcome.ON_RECORD_LINE });
});

test('Restore all and the website unlock promise "no need to buy again" only when the purchase was found', async t => {
  // The real unlock: our server confirms the order, then what it sent cannot be saved.
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 200 }));
  const unused = async () => { throw Error('not reached'); };
  await assert.rejects(websiteUnlock.unlockWebsiteOrder('cs_test_1234567890abc', { saveKit: unused, saveFiles: unused, installBundle: unused }),
    (e: unknown) => outcome.hasMark(e, 'owned'));
  const plain = Error('Network request failed'), found = Object.assign(Error('Network request failed'), { owned: true });
  for (const line of [restoreAll.restoreMessage(plain, false), websiteUnlock.websiteUnlockMessage(plain, false)]) assert.doesNotMatch(line, BUY_AGAIN_SAFE);
  for (const line of [restoreAll.restoreMessage(found, false), websiteUnlock.websiteUnlockMessage(found, false)]) assert.match(line, /do not need to buy it again/);
  // Restore all marks a download that fails for a kit the store says she owns.
  const [kit] = kits.FILE_KITS;
  const owning = { userId: async () => 'u', restore: async () => ({ ...bundleOffers.NO_OWNERSHIP, fileKits: [kit.productId] }) };
  await assert.rejects(restoreAll.restoreFileKits(owning as any, async () => { throw Error('offline'); }), (e: unknown) => outcome.hasMark(e, 'owned'));
});

// The server now says 503 ORDER_UNCHECKED when Stripe cannot be reached. A build already installed does not know
// that code, so it must read as "try again", never as "no paid order".
test('a website order the server could not check asks to try again and never says it was not found', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ error: 'ORDER_UNCHECKED' }), { status: 503 }));
  const failed = await websiteUnlock.unlockWebsiteOrder('cs_test_1234567890abc', {} as any).then(() => Error('unlocked'), (e: Error) => e);
  assert.equal(failed.message, 'ORDER_UNCHECKED');
  assert.match(websiteUnlock.websiteUnlockMessage(failed, false), /could not be opened right now\. Try again/);
});

// --- the real providers, with only the store SDK mocked ---------------------------------------
function load(path: string, require: (name: string) => any, extra: object = {}): any {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports: any = {};
  runInNewContext(code, { exports, require, console: { warn() {}, log() {} }, URL, Date, Promise, Error, setTimeout, clearTimeout, AbortController, ...extra });
  return exports;
}
function sdk(fail: 'lookup' | 'sale') {
  const product = (id: string) => ({ identifier: id, subscriptionPeriod: null, priceString: '$19.99', price: 19.99, currencyCode: 'USD' });
  return { __esModule: true, PRODUCT_CATEGORY: { NON_SUBSCRIPTION: 'n' }, default: {
    configure() {}, isConfigured: async () => true, getCustomerInfo: async () => ({ entitlements: { active: {} } }),
    getProducts: async (ids: string[]) => { if (fail === 'lookup') throw Object.assign(Error('offline'), { code: '10' }); return ids.map(product); },
    purchaseStoreProduct: async () => { throw Object.assign(Error('dropped'), { code: '10' }); },
  } };
}
const openGate = { ...kits, kitPurchaseGate: () => ({ ok: true }) };
test('only the store sale itself can leave a charge unknown, in both real providers', async () => {
  for (const fail of ['lookup', 'sale'] as const) {
    const rc = load('../src/purchases/revenuecat.ts', name => name === 'react-native-purchases' ? sdk(fail) : name === './outcome' ? outcome : openGate);
    const one = new rc.RevenueCat('appl_x').purchase(kits.KIT.productId);
    await assert.rejects(one, (e: unknown) => outcome.hasMark(e, 'atStore') === (fail === 'sale'));

    const account = await load('../src/purchases/bundleAccount.ts', name => name === 'react-native-purchases' ? sdk(fail)
      : name === 'react-native' ? { Platform: { OS: 'ios' } } : name === './outcome' ? outcome : name === './bundleOffers' ? bundleOffers
      : name === '../kit' ? openGate : name === '../previewSamples' ? { PREVIEW_ENABLED: false } : {},
      { process: { env: { EXPO_PUBLIC_AP_REVENUECAT_IOS_KEY: 'appl_x' } } }).bundleAccount();
    await assert.rejects(account.buy(kits.FILE_KITS[0].productId), (e: unknown) => outcome.hasMark(e, 'atStore') === (fail === 'sale'));
  }
});

// --- time limits after payment -----------------------------------------------------------------
const hang = () => new Promise<never>(() => {});
const soon = <T>(work: Promise<T>) => Promise.race([work, new Promise<never>((_, no) => setTimeout(() => no(Error('STILL_WAITING')), 500))]);
test('a kit, bundle or website request that hangs ends, as a failed download she can retry', async t => {
  t.mock.method(globalThis, 'fetch', hang);
  const provider = { userId: async () => 'u', restore: async () => ({ creditKit: true }) } as any;
  await assert.rejects(soon(delivery.restoreKit(provider, async () => true, { creditKit: true }, 20)), (e: any) => e.message === 'DOWNLOAD_TIMED_OUT' && outcome.hasMark(e, 'owned'));
  const account = { userId: async () => 'u', restore: async () => ({ ...bundleOffers.NO_OWNERSHIP, bundle: true }) };
  await assert.rejects(soon(bundleDelivery.restoreBundle(account, async () => {}, 20)), (e: any) => e.message === 'DOWNLOAD_TIMED_OUT' && outcome.hasMark(e, 'owned'));
  await assert.rejects(soon(websiteUnlock.unlockWebsiteOrder('cs_test_abcdefghijklmnop', {} as any, 20)), (e: any) => e.message === 'DOWNLOAD_TIMED_OUT');
});

test('a file download that stalls is cancelled and its part file removed', async () => {
  for (const file of ['kit', 'bundle'] as const) {
    const cancelled: string[] = [], removed: string[] = [];
    const fs = { documentDirectory: 'file:///d/', EncodingType: { Base64: 'base64' },
      createDownloadResumable: (_url: string, to: string) => ({ downloadAsync: hang, cancelAsync: async () => { cancelled.push(to); } }),
      downloadAsync: hang, deleteAsync: async (path: string) => { removed.push(path); }, makeDirectoryAsync: async () => {}, getInfoAsync: async () => ({ exists: false }), readDirectoryAsync: async () => [] };
    const quick = { ...timed, downloadWithin: (f: any, url: string, to: string) => timed.downloadWithin(f, url, to, 20) };
    const module = load(file === 'kit' ? '../src/purchases/kitFiles.ts' : '../src/purchases/bundleFiles.ts', name =>
      name === 'react-native' ? { Platform: { OS: 'ios' } } : name === './timed' ? quick : name === 'expo-file-system/legacy' ? fs
      : name === './bundleDelivery' ? { bundlePath: () => 'file:///d/b.zip', validBundleKits: () => true }
      : name === './kitFileLinks' ? { fileName: () => 'kit.pdf', SIGNATURE: {}, FILES_ORIGIN: '' }
      : name === '../phoneDatabase' ? { phoneDatabase: async () => ({ execAsync: async () => {}, getFirstAsync: async () => null, runAsync: async () => {} }) } : {});
    const work = file === 'kit' ? module.saveKitFiles('rental', [{ type: 'pdf', url: 'https://approvalprep.com/x' }])
      : module.installBundle({ archiveUrl: 'https://approvalprep.com/x', kits: [] });
    await assert.rejects(soon(work), /DOWNLOAD_TIMED_OUT/, file);
    assert.equal(cancelled.length, 1, `${file}: the stalled download is cancelled`);
    assert.ok(removed.includes(cancelled[0]), `${file}: its partial file is removed`);
  }
});

// --- the three buying screens ------------------------------------------------------------------
type Name = 'unlock' | 'files' | 'bundle';
interface World { sale: () => Promise<any>; owns: () => boolean; restore?: () => Promise<void>; download: () => Promise<void>; saved: boolean; disk?: Map<string, string>; writeFails?: boolean }
// The phone's own database, kept on the world: a second screen on the same world is the app opened again.
// `writeFails` is a phone that can still read but cannot write (a full disk).
function phone(disk: Map<string, string>, writeFails: () => boolean) {
  return load('../src/purchases/openSale.ts', () => ({ storageDeadline: (work: Promise<unknown>) => work, phoneDatabase: async () => ({
    execAsync: async () => {},
    getFirstAsync: async (_sql: string, product: string) => disk.has(product) ? { line: disk.get(product) } : null,
    runAsync: async (sql: string, product: string, line: string) => { if (writeFails()) throw Error('database or disk is full'); if (sql.startsWith('DELETE')) disk.delete(product); else disk.set(product, line); },
  }) }));
}
function screen(name: Name, world: World) {
  const states: any[] = []; const felt: string[] = []; let index = 0; let focus: (() => unknown) | undefined;
  const disk = world.disk ??= new Map<string, string>();
  const none = bundleOffers.NO_OWNERSHIP;
  const product = name === 'unlock' ? kits.KIT.productId : name === 'files' ? kits.FILE_KITS[0].productId : kits.COMPLETE_BUNDLE.productId;
  const file = kits.FILE_KITS[0];
  const ownership = () => !world.owns() ? none : name === 'unlock' ? { ...none, creditKit: true } : name === 'bundle' ? { ...none, bundle: true, creditKit: true, explanationKit: true } : { ...none, bundle: true, creditKit: true, explanationKit: true };
  const account = { mock: false, products: async () => [], ownership: async () => ownership(), refresh: async () => ownership(),
    restore: async () => { await world.restore?.(); return ownership(); }, userId: async () => 'u', buy: async () => { await world.sale(); } };
  const provider = { mode: 'store', products: async () => [{ id: product, price: '$19.99' }], restore: async () => { await world.restore?.(); return { creditKit: world.owns() }; }, userId: async () => 'u' };
  const module = load(`../app/(tabs)/letters/${name}.tsx`, id => {
    if (id === 'react/jsx-runtime') { const jsx = (type: any, props: any) => ({ type, props }); return { jsx, jsxs: jsx, Fragment: 'Fragment' }; }
    if (id === 'react') return { useState: (initial: any) => { const slot = index++; if (!(slot in states)) states[slot] = initial; return [states[slot], (v: any) => { states[slot] = typeof v === 'function' ? v(states[slot]) : v; }]; }, useCallback: (cb: any) => cb };
    if (id === 'expo-router') return { useLocalSearchParams: () => ({ kit: name === 'files' ? file.sku : 'credit-letter-kit' }), useFocusEffect: (effect: () => unknown) => { focus = effect; }, router: { push() {}, replace() {} } };
    if (id === 'react-native') return { Text: 'Text', Linking: {} };
    if (id.endsWith('/outcome')) return outcome;
    if (id.endsWith('/haptics')) return { haptics: { tap: () => felt.push('tap'), success: () => felt.push('success'), error: () => felt.push('error') } };
    if (id.endsWith('/openSale')) return phone(disk, () => !!world.writeFails);
    if (id.endsWith('/ui')) return { Button: 'Button', Row: 'Row', Sheet: 'Sheet', Screen: 'Screen' };
    if (id.endsWith('/kit')) return { ...kits, KIT_SALES_ENABLED: true };
    if (id.endsWith('/bundleOffers')) return bundleOffers;
    if (id.endsWith('/offers')) return realOffers;
    if (id.endsWith('/bundleAccount')) return { bundleAccount: async () => account };
    if (id.endsWith('/provider')) return { buyKit: async () => { await world.sale(); return { creditKit: true }; } };
    if (id.endsWith('/purchases')) return { purchases: async () => provider };
    if (id.endsWith('/delivery')) return { restoreKit: async (_p: unknown, _s: unknown, owned: any) => { if (!owned?.creditKit) return false; await outcome.marked('owned', world.download); world.saved = true; return true; } };
    if (id.endsWith('/bundleDelivery')) return { restoreBundle: async (a: any) => { if (!(await a.restore()).bundle) return false; await outcome.marked('owned', world.download); world.saved = true; return true; } };
    if (id.endsWith('/kitFiles')) return { downloadKitFiles: async () => { await world.download(); world.saved = true; }, kitFilesOnPhone: async () => [] };
    if (id.endsWith('/kitTemplates')) return { KIT_ID: 'credit-letter-kit', EXPLANATION_KIT_ID: 'letter-of-explanation-kit', loadDeliveredKit: async () => world.saved ? {} : null, saveDeliveredKit: async () => true };
    if (id.endsWith('/bundleFiles')) return { bundleFile: async () => world.saved ? 'file:///d/b.zip' : null, installBundle: async () => {}, shareBundle: async () => {} };
    if (id.endsWith('/previewSamples')) return { PREVIEW_ENABLED: false };
    if (id.endsWith('/prices')) return { storePrices: async () => ({ [product]: '$19.99' }) };
    if (id.endsWith('/letters')) return { LETTERS: [], EXPLANATION_LETTERS: [] };
    return new Proxy({ __esModule: true } as any, { get: (t, key) => key in t ? (t as any)[key] : String(key) });
  });
  const render = () => {
    index = 0;
    const out: any[] = [];
    const walk = (n: any) => { if (Array.isArray(n)) n.forEach(walk); else if (n && typeof n === 'object') { out.push(n); walk(n.props?.children); } };
    walk(module.default());
    return out;
  };
  const buttons = () => render().filter(n => n.type === 'Button');
  return {
    render, buttons, felt,
    buy: () => buttons().find(n => /^Get (this kit|the bundle)|Store price|once$/.test(n.props.label)),
    retry: () => buttons().find(n => n.props.label === 'Try the download again'),
    message: () => String(render().find(n => n.type === 'Text' && n.props.accessibilityRole === 'alert')?.props.children ?? ''),
    async press(label: string | RegExp) {
      const button = buttons().find(n => typeof label === 'string' ? n.props.label === label : label.test(n.props.label));
      assert.ok(button && !button.props.disabled, `${name}: ${label} is on screen and enabled`);
      button.props.onPress();
      for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0));
    },
    /** The screen comes into view: its focus effect runs, as on a fresh open. */
    async open() {
      render(); focus!();
      for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0));
    },
    /** The screen's focus effect is not run; set what it would have read. */
    seed() {
      render();
      const set = (match: (v: any) => boolean, value: any) => { const at = states.findIndex(match); if (at >= 0) states[at] = value; };
      if (name === 'unlock') set(v => v === null, { id: product, price: '$19.99' });
      if (name === 'files') set(v => Array.isArray(v) && !v.length, [{ id: product, price: '$19.99' }]);
      if (name === 'bundle') { set(v => Array.isArray(v), [{ id: product, price: '$29.99' }]); states[6] = true; } // 6 = `ready` in bundle.tsx
    },
  };
}
const BUY = /^Get (this kit|the bundle), \$/;
const online = async () => {};
for (const name of ['unlock', 'files', 'bundle'] as const) {
  test(`${name}: an unconfirmed charge holds the buy button until Restore answers`, async () => {
    let restore = async () => { throw Error('offline'); };
    const world: World = { sale: async () => { throw store('2'); }, owns: () => false, restore: () => restore(), download: online, saved: false };
    const s = screen(name, world); s.seed();
    await s.press(BUY);
    assert.equal(s.message(), outcome.UNKNOWN_LINE);
    assert.deepEqual(s.felt, ['error']);
    assert.equal(s.buy()?.props.disabled, true, 'she cannot pay twice');
    const shown = s.render();
    const alert = shown.findIndex(n => n.type === 'Text' && n.props.accessibilityRole === 'alert');
    assert.ok(alert >= 0 && alert < shown.findIndex(n => n.type === 'Button' && BUY.test(n.props.label)), 'the reason sits above the greyed button');
    await s.press('Restore purchase');
    assert.equal(s.message(), outcome.NOT_CHECKED_LINE);
    assert.equal(s.buy()?.props.disabled, true, 'a Restore that failed is not an answer');
    restore = online as any;
    await s.press('Restore purchase');
    assert.equal(s.message(), outcome.NONE_YET_LINE);
    assert.deepEqual(s.felt, ['error'], 'Restore is a quiet button: it never buzzes');
    assert.equal(s.buy()?.props.disabled, false, 'the store answered: she may buy');
  });

  test(`${name}: paid but not downloaded offers the download again, never the sale`, async () => {
    let owns = false, fail = true;
    const world: World = { sale: async () => { owns = true; }, owns: () => owns, download: async () => { if (fail) throw Error('DOWNLOAD_TIMED_OUT'); }, saved: false };
    const s = screen(name, world); s.seed();
    await s.press(BUY);
    assert.equal(s.message(), outcome.PAID_LINE);
    assert.deepEqual(s.felt, ['error'], 'paid, but the files did not arrive');
    assert.equal(s.buy(), undefined, 'no buy button after a payment');
    // Once the store shows a document kit as hers, its own "Your files" block is the download.
    if (name === 'files') return assert.ok(s.render().some(n => n.type === 'KitFiles'));
    assert.ok(s.retry());
    fail = false;
    await s.press('Try the download again');
    assert.equal(world.saved, true);
    assert.deepEqual(s.felt, ['error', 'success']);
    assert.equal(s.retry(), undefined);
  });

  test(`${name}: cancelled says nothing was charged and leaves her free to buy`, async () => {
    const world: World = { sale: async () => { throw store('1', { userCancelled: true }); }, owns: () => false, download: online, saved: false };
    const s = screen(name, world); s.seed();
    await s.press(BUY);
    assert.match(s.message(), /Nothing was charged/);
    assert.deepEqual(s.felt, [], 'she closed the store sheet: nothing went wrong');
    assert.equal(s.buy()?.props.disabled, false);
  });
}

test('files: a payment the store does not show yet offers the download again, never the sale', async () => {
  let shown = false;
  const world: World = { sale: online as any, owns: () => shown, download: online, saved: false };
  const s = screen('files', world); s.seed();
  await s.press(BUY);
  assert.equal(s.message(), outcome.NOT_SHOWN_LINE);
  assert.equal(s.buy(), undefined, 'no buy button after a payment');
  assert.deepEqual(s.felt, ['error'], 'paid, but no files yet');
  shown = true;
  await s.press('Try the download again');
  assert.equal(world.saved, true);
  assert.deepEqual(s.felt, ['error', 'success'], 'the files are on the phone');
});


test('a kit screen shows its price button before the list of what is inside', () => {
  for (const name of ['unlock', 'files'] as const) {
    const s = screen(name, { sale: online as any, owns: () => false, download: online, saved: false }); s.seed();
    const nodes = s.render();
    const buy = nodes.findIndex(n => n.type === 'Button' && BUY.test(n.props.label));
    assert.ok(buy >= 0 && buy < nodes.findIndex(n => n.type === 'Sheet'), name);
  }
});

// --- the app closed before a purchase was settled (sweep P1, 24 Dec 2026) ---------------------
// Both stores sell these as non-consumables, but until the store has told the app, only the phone knows
// a sale was started. Opening the app again must not offer the same sale before Restore has answered.
const unanswered = () => new Promise<never>(() => {});
for (const name of ['unlock', 'files', 'bundle'] as const) {
  for (const os of ['apple', 'google'] as const) {
    test(`${name}, ${os}: closed on the store sheet and reopened, the buy button waits for Restore`, async () => {
      let calls = 0, owns = false;
      // The first call charges and the app dies before the answer. A second one is free on Apple and
      // refused by Google (ITEM_ALREADY_OWNED); the screen must not make it either way.
      const sale = async () => { calls++; if (calls === 1) return unanswered(); if (os === 'google') throw store('6'); };
      const world: World = { sale, owns: () => owns, download: online, saved: false };
      const first = screen(name, world); await first.open(); await first.press(BUY);
      const again = screen(name, world); await again.open();
      assert.equal(again.buy()?.props.disabled, true, 'the buy button is greyed after the restart');
      assert.equal(again.message(), outcome.UNKNOWN_LINE);
      again.buy()!.props.onPress();
      for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0));
      assert.equal(calls, 1, 'the store is not asked to sell it a second time');
      owns = true;
      await again.press('Restore purchase');
      assert.equal(world.saved, true, 'Restore brings the purchase');
      assert.equal(world.disk!.size, 0, 'and nothing is left waiting');
    });
    test(`${name}, ${os}: a payment still waiting for approval stays held after a restart`, async () => {
      const world: World = { sale: async () => { throw store('20'); }, owns: () => false, download: online, saved: false };
      const first = screen(name, world); await first.open(); await first.press(BUY);
      const again = screen(name, world); await again.open();
      assert.equal(again.buy()?.props.disabled, true);
      assert.equal(again.message(), outcome.PENDING_LINE);
      await again.press('Restore purchase');
      assert.equal(again.buy()?.props.disabled, false, 'the store answered: she may buy, so she is never locked out');
      const third = screen(name, world); await third.open();
      assert.equal(third.buy()?.props.disabled, false, 'and it stays answered');
    });
  }
  test(`${name}: paid, not downloaded, closed: reopened it says to Restore and does not sell`, async () => {
    const world: World = { sale: async () => {}, owns: () => false, download: async () => { throw new Error('offline'); }, saved: false };
    const first = screen(name, world); await first.open(); await first.press(BUY);
    const again = screen(name, world); await again.open();
    assert.equal(again.buy()?.props.disabled, true);
    assert.equal(again.message(), outcome.KEPT_PAID_LINE);
  });
  test(`${name}: a cancelled purchase leaves nothing held`, async () => {
    const world: World = { sale: async () => { throw store('1', { userCancelled: true }); }, owns: () => false, download: online, saved: false };
    const first = screen(name, world); await first.open(); await first.press(BUY);
    const again = screen(name, world); await again.open();
    assert.equal(again.buy()?.props.disabled, false);
    assert.equal(again.message(), '');
  });
  test(`${name}: a payment the store reports as failed leaves nothing held`, async () => {
    const world: World = { sale: async () => { throw store('4'); }, owns: () => false, download: online, saved: false };
    const first = screen(name, world); await first.open(); await first.press(BUY);
    assert.equal(world.disk!.size, 0);
    const again = screen(name, world); await again.open();
    assert.equal(again.buy()?.props.disabled, false);
    assert.equal(again.message(), '');
  });
  test(`${name}: a buyer who was not charged can ask for the buy button again, without Restore`, async () => {
    let calls = 0;
    // Offline at Restore, so Restore cannot answer: the hold must still have a way out.
    const world: World = { sale: async () => { calls++; if (calls === 1) return unanswered(); throw store('1', { userCancelled: true }); },
      owns: () => false, restore: async () => { throw new Error('offline'); }, download: online, saved: false };
    const first = screen(name, world); await first.open(); await first.press(BUY);
    const again = screen(name, world); await again.open();
    await again.press('Restore purchase');
    assert.equal(again.buy()?.props.disabled, true, 'a Restore that could not answer keeps the hold');
    await again.press(outcome.NOT_CHARGED_LABEL);
    assert.equal(world.disk!.size, 0);
    assert.equal(again.buy()?.props.disabled, false, 'the buy button is back');
    await again.press(BUY);
    assert.equal(calls, 2);
  });
  test(`${name}: a confirmed payment is never offered the not-charged button`, async () => {
    const world: World = { sale: async () => {}, owns: () => false, download: online, saved: false };
    const first = screen(name, world); await first.open(); await first.press(BUY);
    const again = screen(name, world); await again.open();
    await assert.rejects(async () => again.press(outcome.NOT_CHARGED_LABEL));
  });
  test(`${name}: the sale record cannot be written: no charge starts, she is told so and can try again`, async () => {
    let calls = 0, owns = false;
    const world: World = { sale: async () => { calls++; owns = true; }, owns: () => owns, download: online, saved: false, writeFails: true };
    const s = screen(name, world); await s.open(); await s.press(BUY);
    assert.equal(calls, 0, 'the store is never asked to charge');
    assert.equal(s.message(), outcome.NOT_STARTED_LINE);
    assert.equal(s.buy()?.props.disabled, false, 'the buy button is still hers to press');
    assert.equal(s.buttons().some(n => n.props.label === outcome.NOT_CHARGED_LABEL), false, 'nothing is held');
    await s.open();
    assert.equal(s.message(), outcome.NOT_STARTED_LINE, 'the screen reading itself again does not wipe the reason');
    world.writeFails = false;
    await s.press(BUY);
    assert.equal(calls, 1, 'the second try is sold, once');
    assert.equal(world.saved, true);
  });
  test(`${name}: when the store already shows the purchase, nothing is held and nothing is sold`, async () => {
    const world: World = { sale: async () => {}, owns: () => true, download: online, saved: false, disk: new Map() };
    const product = name === 'unlock' ? kits.KIT.productId : name === 'files' ? kits.FILE_KITS[0].productId : kits.COMPLETE_BUNDLE.productId;
    world.disk!.set(product, outcome.UNKNOWN_LINE);
    const s = screen(name, world); await s.open();
    assert.equal(s.buy(), undefined);
    assert.equal(s.message(), '');
    assert.equal(world.disk!.size, 0, 'the old record is cleared');
  });
}
