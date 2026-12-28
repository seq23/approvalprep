// The Android app sells the credit letter kit at its own store price, which differs from the
// web price, so a page that states the web price beside the app button states this one too.
// It comes from the app's own list (src/lib/appUpgrade.mjs); copy kept as data writes {appKit}.
import { KIT_PRICES } from "./appUpgrade.mjs";
import { priceLabelFromCents } from "./kitPrice.mjs";

export const APP_KIT_PRICE = priceLabelFromCents(Math.round(KIT_PRICES.ap_credit_kit * 100));
export const fillAppPrice = (value) => JSON.parse(JSON.stringify(value).replaceAll("{appKit}", APP_KIT_PRICE));
