// Fills the placeholders in data/content/rival_promo_pages.json. The data never types our price or
// what the kit holds: both come from the product records, so a change there changes every page.
// Read by src/components/RivalPromoPage.astro and scripts/validate/rival-promo-pages.mjs.

/** "10 letters, a checklist and a mailing log", counted from the kit's own included offerings. */
export function kitContents(products, sku = "credit-letter-kit") {
  const list = products.find((product) => product.sku === sku)?.included_offerings || [];
  const letters = list.filter((item) => /\bletter\b|^request to/i.test(item)).length;
  const checklist = list.some((item) => /checklist/i.test(item));
  const log = list.some((item) => /\blog\b/i.test(item));
  if (!letters || !checklist || !log) throw new Error(`rivalPage: ${sku} no longer holds letters, a checklist and a log: reword {kitContents}`);
  return `${letters} letters, a checklist and a mailing log`;
}

/** Replaces {kit}, {appKit} and {kitContents} in every string of a record. */
export function fill(value, vars) {
  if (typeof value === "string") return value.replaceAll("{kitContents}", vars.kitContents).replaceAll("{kit}", vars.kit).replaceAll("{appKit}", vars.appKit);
  if (Array.isArray(value)) return value.map((item) => fill(item, vars));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fill(item, vars)]));
  return value;
}
