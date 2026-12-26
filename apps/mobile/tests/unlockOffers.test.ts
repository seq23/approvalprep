import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as kits from '../src/kit';
import * as offers from '../src/purchases/bundleOffers';
import * as realOffers from '../src/offers';
import * as told from '../src/purchases/outcome';
test('kit screen orders offers and routes options without reselling owned kits', async () => {
  for (const requested of ['credit-letter-kit', 'letter-of-explanation-kit']) {
    for (const creditKit of [false, true]) for (const explanationKit of [false, true]) for (const bundle of [false, true]) {
      const ownership = { creditKit: creditKit || bundle, explanationKit: explanationKit || bundle, bundle };
      const states: any[] = []; let index = 0; let focus!: () => void;
      const routes: any[] = [];
      const source = readFileSync(new URL('../app/(tabs)/letters/unlock.tsx', import.meta.url), 'utf8');
      const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
      const exports: any = {};
      const prices = [kits.KIT.productId, kits.EXPLANATION_KIT.productId, kits.COMPLETE_BUNDLE.productId, ...kits.UPGRADE_IDS].map(id => ({ id, price: `price:${id}` }));
      runInNewContext(compiled, { exports, console, require: (name: string) => {
        if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
        if (name === 'react') return { useState: (initial: any) => { const slot = index++; if (!(slot in states)) states[slot] = initial; return [states[slot], (value: any) => { states[slot] = typeof value === 'function' ? value(states[slot]) : value; }]; }, useCallback: (cb: any) => cb };
        if (name === 'expo-router') return { useLocalSearchParams: () => ({ kit: requested }), useFocusEffect: (cb: any) => { focus = cb; }, router: { push: (route: any) => routes.push(route) } };
        if (name === 'react-native') return { Text: 'Text', Linking: {} };
        if (name.endsWith('/outcome')) return told;
        if (name.endsWith('/openSale')) return { openSale: async () => null, noteSale: async () => {} };
        if (name.endsWith('/ui')) return { Button: 'Button', Row: 'Row', Sheet: 'Sheet', Screen: 'Screen' };
        if (name.endsWith('/haptics')) return { haptics: { tap: () => {}, success: () => {}, error: () => {} } };
        if (name.endsWith('/theme')) return { type: {} };
        if (name.endsWith('/copy')) return { HONEST_LIMIT: 'limit', REQUEST_LINE: 'request' };
        if (name.endsWith('/previewSamples')) return { PREVIEW_ENABLED: false };
        if (name.endsWith('/offers')) return { TRACKING_LINE: 'tracking', kitOfferFor: () => ({ name: 'Other kit', what: 'what', productId: 'other' }), websiteDifference: () => 'difference', productName: realOffers.productName, productRoute: realOffers.productRoute, siteSkuFor: realOffers.siteSkuFor, BUNDLE_LINE: realOffers.BUNDLE_LINE, KIT_ORDER: realOffers.KIT_ORDER, upgradeLine: realOffers.upgradeLine };
        if (name.endsWith('/KitFiles')) return { KitFiles: 'KitFiles' }; if (name.endsWith('/MortgageMoment')) return { UnderwriterGuide: 'UnderwriterGuide' };
        if (name.endsWith('/more')) return { CREDIT_REPAIR_DEFENSE_LABEL: 'Why we\u2019re not a credit repair company', CREDIT_REPAIR_DEFENSE_URL: 'https://approvalprep.com/credit-repair-disclaimer/' };
        // Buying is on here, so the Get button counts as an offer exactly when the kit is for sale.
        if (name.endsWith('/kit')) return { ...kits, KIT_SALES_ENABLED: true };
        if (name.endsWith('/letters')) return { LETTERS: [], EXPLANATION_LETTERS: [] };
        if (name.endsWith('/kitTemplates')) return { KIT_ID: 'credit-letter-kit', EXPLANATION_KIT_ID: 'letter-of-explanation-kit', loadDeliveredKit: async (id: string) => (id === 'credit-letter-kit' ? ownership.creditKit : ownership.explanationKit) ? {} : null };
        if (name.endsWith('/bundleOffers')) return offers;
        if (name.endsWith('/bundleFiles')) return { bundleFile: async () => bundle ? 'file' : null };
        if (name.endsWith('/bundleAccount')) return { bundleAccount: async () => ({ ownership: async () => ownership, products: async () => prices }) };
        if (name.endsWith('/purchases')) return { purchases: async () => ({ products: async () => prices, mode: 'store' }) };
        if (name.endsWith('/provider')) return { purchaseCancelled: () => false, CANCELLED_LINE: 'cancelled' };
        if (name.endsWith('/nav')) return { openFrom: () => {} };
        if (name.endsWith('/delivery') || name.endsWith('/bundleDelivery')) return {};
        throw Error(name);
      } });
      const render = () => { index = 0; return exports.default(); };
      render(); focus(); await new Promise(resolve => setImmediate(resolve));
      const flatten = (node: any): any[] => !node ? [] : Array.isArray(node) ? node.flatMap(flatten) : typeof node === 'object' ? [node, ...flatten(node.props?.children)] : [];
      // A kit she owns also opens the website kit's own files (her ruling 13 Nov 2026).
      const mine = requested === 'credit-letter-kit' ? ownership.creditKit : ownership.explanationKit;
      const files = flatten(render()).filter(e => e.type === 'KitFiles');
      assert.equal(files.length, mine ? 1 : 0);
      // The Letter of Explanation Kit screen maps the underwriter's questions to its letters; tappable once owned.
      const guide = flatten(render()).filter(e => e.type === 'UnderwriterGuide');
      assert.equal(guide.length, requested === 'credit-letter-kit' ? 0 : 1);
      if (guide.length) assert.equal(guide[0].props.open, mine);
      // Beside the price, before anything is bought: why we are not a credit repair company.
      assert.equal(flatten(render()).some(e => e.type === 'Button' && e.props.label === 'Why we\u2019re not a credit repair company ›'), !mine);
      if (mine) assert.equal(files[0].props.sku, requested === 'credit-letter-kit' ? 'credit-letter-kit' : 'letter-of-explanation');
      const expected = offers.offersFor(ownership, requested === 'credit-letter-kit' ? 'credit' : 'explanation');
      const enabled = flatten(render()).filter(e => (e.type === 'Row' || (e.type === 'Button' && e.props.label.startsWith('Get this kit'))) && !e.props.disabled);
      assert.equal(enabled.length, expected.length);
      for (let n = 0; n < expected.length; n++) {
        const element = enabled[n];
        assert.ok((element.props.sub || element.props.label).includes(`price:${expected[n]}`));
        if (element.type === 'Row') {
          element.props.onPress(); const route = routes.pop();
          assert.equal(route.pathname, expected[n] === kits.COMPLETE_BUNDLE.productId || kits.isUpgrade(expected[n]) ? '/letters/bundle' : '/letters/unlock');
          if (route.pathname === '/letters/unlock') assert.equal(route.params.kit, expected[n] === kits.KIT.productId ? 'credit-letter-kit' : 'letter-of-explanation-kit');
        }
      }
    }
  }
});

test('Restore messages survive ownership refresh even when the store is offline', async () => {
  for (const outcome of ['success', 'missing', 'partial', 'failure', 'bundle']) for (const offline of [false, true]) {
    const states: any[] = []; let index = 0; let focus!: () => void;
    let delivered = false; let refresh = false;
    // 'bundle' is a bundle buyer on a new phone: no single-kit purchase exists for her.
    const bundleOwner = outcome === 'bundle';
    const source = readFileSync(new URL('../app/(tabs)/letters/unlock.tsx', import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    const exports: any = {};
    runInNewContext(compiled, { exports, console: { warn() {} }, require: (name: string) => {
      if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
      if (name === 'react') return {
        useState: (initial: any) => { const slot = index++; if (!(slot in states)) states[slot] = initial; return [states[slot], (value: any) => { states[slot] = typeof value === 'function' ? value(states[slot]) : value; }]; },
        useCallback: (cb: any) => cb,
      };
      if (name === 'expo-router') return { useLocalSearchParams: () => ({}), useFocusEffect: (cb: any) => { focus = cb; }, router: {} };
      if (name === 'react-native') return { Text: 'Text', Linking: {} };
      if (name.endsWith('/outcome')) return told;
      if (name.endsWith('/openSale')) return { openSale: async () => null, noteSale: async () => {} };
      if (name.endsWith('/ui')) return { Button: 'Button', Row: 'Row', Sheet: 'Sheet', Screen: 'Screen' };
      if (name.endsWith('/haptics')) return { haptics: { tap: () => {}, success: () => {}, error: () => {} } };
      if (name.endsWith('/theme')) return { type: {} };
      if (name.endsWith('/copy')) return { HONEST_LIMIT: 'limit', REQUEST_LINE: 'request' };
      if (name.endsWith('/previewSamples')) return { PREVIEW_ENABLED: false };
      if (name.endsWith('/offers')) return { TRACKING_LINE: 'tracking', kitOfferFor: () => ({ name: 'Other kit', what: 'what', productId: 'other' }), websiteDifference: () => 'difference', productName: realOffers.productName, productRoute: realOffers.productRoute, siteSkuFor: realOffers.siteSkuFor, BUNDLE_LINE: realOffers.BUNDLE_LINE, KIT_ORDER: realOffers.KIT_ORDER, upgradeLine: realOffers.upgradeLine };
        if (name.endsWith('/KitFiles')) return { KitFiles: 'KitFiles' }; if (name.endsWith('/MortgageMoment')) return { UnderwriterGuide: 'UnderwriterGuide' };
        if (name.endsWith('/more')) return { CREDIT_REPAIR_DEFENSE_LABEL: 'Why we\u2019re not a credit repair company', CREDIT_REPAIR_DEFENSE_URL: 'https://approvalprep.com/credit-repair-disclaimer/' };
      if (name.endsWith('/kit')) return kits;
      if (name.endsWith('/letters')) return { LETTERS: [], EXPLANATION_LETTERS: [] };
      if (name.endsWith('/kitTemplates')) return {
        KIT_ID: 'credit-letter-kit', EXPLANATION_KIT_ID: 'letter-of-explanation-kit',
        loadDeliveredKit: async (id: string) => delivered && id === 'credit-letter-kit' ? {} : null,
        saveDeliveredKit: async () => { delivered = true; },
      };
      if (name.endsWith('/bundleOffers')) return offers;
      if (name.endsWith('/bundleFiles')) return { bundleFile: async () => null, installBundle: async () => { delivered = true; } };
      if (name.endsWith('/bundleDelivery')) return { restoreBundle: async (_account: unknown, install: () => Promise<void>) => { if (!bundleOwner) return false; await install(); return true; } };
      if (name.endsWith('/bundleAccount')) return { bundleAccount: async () => ({ products: async () => [], ownership: async () => offers.NO_OWNERSHIP }) };
      if (name.endsWith('/purchases')) return { purchases: async () => ({ products: async () => {
        if (refresh && offline) throw Error('offline');
        return [];
      }, restore: async () => ({}), mode: 'mock' }) };
      if (name.endsWith('/provider')) return { purchaseCancelled: () => false, CANCELLED_LINE: 'cancelled' };
      if (name.endsWith('/nav')) return { openFrom: () => {} };
      if (name.endsWith('/delivery')) return { restoreKit: async (_provider: unknown, save: () => Promise<void>) => {
        if (outcome === 'success' || outcome === 'partial') await save();
        if (outcome === 'partial') throw Error('KIT_RESTORE_PARTIAL');
        if (outcome === 'failure') throw Error('STORE_ACCOUNTS_NOT_READY');
        return outcome === 'success';
      } };
      throw Error(name);
    } });
    const flatten = (node: any): any[] => !node ? [] : Array.isArray(node) ? node.flatMap(flatten) : typeof node === 'object' ? [node, ...flatten(node.props?.children)] : [];
    const render = () => { index = 0; return flatten(exports.default()); };
    const alert = () => render().find(node => node.props.accessibilityRole === 'alert')?.props.children;
    render(); focus(); await new Promise(resolve => setImmediate(resolve));
    render().find(node => node.type === 'Button' && node.props.label === 'Restore purchase').props.onPress();
    await new Promise(resolve => setImmediate(resolve));
    const result = alert();
    assert.ok(result, `Restore must report ${outcome}`);
    assert.equal(delivered, outcome === 'success' || outcome === 'partial' || outcome === 'bundle');
    // The revision dependency reruns the focus effect after Restore finishes.
    refresh = true; render(); focus(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(alert(), result, `${outcome} result must survive ${offline ? 'offline' : 'successful'} refresh`);
    if (delivered) assert.ok(render().some(node => node.props.label === 'Write a kit letter ›'));
  }
});

// Counsel pass 12 Dec 2026: the unlock screen says, under the buy button, that a kit is not legal advice.
test('the unlock screen shows the not-legal-advice line under the buy button', () => {
  const src = readFileSync(new URL('../app/(tabs)/letters/unlock.tsx', import.meta.url), 'utf8');
  assert.match(realOffers.NOT_LEGAL_ADVICE_LINE, /not legal advice/i);
  const buy = src.indexOf('{NO_SUBSCRIPTION_LINE}'), line = src.indexOf('{NOT_LEGAL_ADVICE_LINE}');
  assert.ok(buy > 0 && line > buy, 'the line renders right after the no-subscription line');
});
