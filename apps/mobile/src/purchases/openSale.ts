// A sale that is not settled is written on the phone: closing the app must not bring the buy button
// back before Restore has answered. A Restore that finds nothing clears it, so it never locks anyone out.
import { phoneDatabase, storageDeadline } from '../phoneDatabase';

async function table() {
  const db = await phoneDatabase('approvalprep-kit.db');
  await storageDeadline(db.execAsync('CREATE TABLE IF NOT EXISTS open_sales (product TEXT PRIMARY KEY NOT NULL, line TEXT NOT NULL);'));
  return db;
}
/** What to tell the buyer about an unsettled sale of this product, or null when there is none. */
export async function openSale(product: string): Promise<string | null> {
  const db = await table();
  return (await storageDeadline(db.getFirstAsync<{ line: string }>('SELECT line FROM open_sales WHERE product = ?', product)))?.line ?? null;
}
/** A line keeps the sale open; null settles it. A failed write throws: before a sale, nothing is sold. */
export async function noteSale(product: string, line: string | null): Promise<void> {
  const db = await table();
  await storageDeadline(line === null
    ? db.runAsync('DELETE FROM open_sales WHERE product = ?', product)
    : db.runAsync('INSERT OR REPLACE INTO open_sales (product, line) VALUES (?, ?)', product, line));
}
