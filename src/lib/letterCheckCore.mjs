// The free dispute-letter checker. It runs only in the reader's browser: this file is the whole
// grader, a pure function of the pasted text. No network call, no storage, no model: the letter
// never leaves the page (scripts/validate/letter-check.mjs holds that, and the grading below).
//
// What it can and cannot do, said on the page too: it looks for the PARTS a dispute letter to a
// credit bureau needs (the FTC's sample dispute letter is the reference) and for lines that are
// known to hurt a dispute. It reads words, not meaning, so every finding is "we did not find",
// never "you did not write", and a complete letter is never a promise of any result (R-ADV-13).
import { SELF_HELP_LINE } from "./letterStudioCore.mjs";

export { SELF_HELP_LINE };
export const MIN_WORDS = 20;
export const SOURCES = {
  ftcSample: { label: "FTC: Disputing errors on your credit reports (sample letter)", url: "https://consumer.ftc.gov/articles/disputing-errors-your-credit-reports" },
  cfpbDispute: { label: "CFPB: How do I dispute an error on my credit report?", url: "https://www.consumerfinance.gov/ask-cfpb/how-do-i-dispute-an-error-on-my-credit-report-en-314/" },
  identityTheft: { label: "IdentityTheft.gov (FTC)", url: "https://www.identitytheft.gov/" },
};

const BUREAU = /\b(equifax|experian|trans\s?union)\b/i;
const sentences = (text) => text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
const anySentence = (text, a, b) => sentences(text).some((s) => a.test(s) && b.test(s));

// An address block is the sender's unless the lines naming it are a bureau or a company: a
// letter that holds only the bureau's address must still be told to add its own.
const RECIPIENT_NAME = /\b(equifax|experian|trans\s?union|llc|inc|corp(oration)?|bank|services|collections?|attn|attention|dispute (center|department)|credit (card|union))\b/i;
function senderAddressFound(t) {
  const lines = t.split("\n");
  return lines.some((line, i) => {
    if (!/\b\d{5}(?:-\d{4})?\b/.test(line)) return false;
    let street = -1;
    for (let k = i; k >= Math.max(0, i - 2); k--) if (/^\s*(\d+\s+\S+|p\.?\s?o\.?\s?box\b)/i.test(lines[k])) { street = k; break; }
    if (street < 0) return false;
    const names = lines.slice(Math.max(0, street - 3), street).join(" ");
    return !RECIPIENT_NAME.test(names);
  });
}

/** The parts every bureau dispute letter needs. Each test reads structure, never intent. */
const PARTS = [
  {
    id: "name-address",
    label: "Your name and mailing address",
    test: (t) => senderAddressFound(t),
    fix: "Put your full name and mailing address at the top, with the ZIP code. The bureau uses them to find your file and to write back.",
  },
  {
    id: "file-details",
    label: "Details that find your file",
    test: (t) => /\b(date of birth|birth ?date|d\.?o\.?b\.?|born on)\b/i.test(t) || /\b(social security|ssn|ss#)\b/i.test(t) || /\b\d{3}-\d{2}-\d{4}\b/.test(t),
    fix: "Add your date of birth and Social Security number. The bureaus ask for both so they can match the letter to your file.",
  },
  {
    id: "account",
    label: "The account you are disputing",
    test: (t) => /\b(account|acct\.?)\s*(number|no\.?|#)?\s*:?\s*[x*•\d][x*•\d\s-]{2,}/i.test(t) || /\b(ending|ends) in\s*\d{3,4}\b/i.test(t) || /\b(account|acct\.?)\b[^\n.]{0,60}\d{4}/i.test(t),
    fix: "Name the creditor and the account number (the last four digits are enough) exactly as they appear on your report.",
  },
  {
    id: "error",
    label: "What exactly is wrong",
    test: (t) => anySentence(t,
      /\b(inaccurate|incorrect|wrong|not mine|never (been |was )?late|on time|paid (in full|off)|was paid|duplicate|not my account|never opened|identity theft|fraudulent|error|mistake|should (show|read|say|be)|reported as|shows? (as|that|a|me)|listed as)\b/i,
      /(\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b|\b\d{1,2}\/\d{1,2}|\b(19|20)\d{2}\b|\$\s?\d|\bshould (show|read|say|be)\b|\bnot mine\b|\bnever opened\b|\bduplicate\b)/i),
    fix: "Say what the report shows, what is wrong with it and what it should say instead, with the date or amount. For example: \"The Capital One account ending in 4471 shows a 60-day late payment in March 2026. I paid on time on March 3, 2026, as my bank statement shows.\"",
  },
  {
    id: "ask",
    label: "What you are asking for",
    test: (t) => /\b(please|i (am )?(ask|request)(ing)?|i would like you to|kindly)\b[^.\n]{0,80}\b(correct|delete|remove|update|investigate|reinvestigate|fix|amend|block)/i.test(t) || /\b(request|ask) (that|you)\b[^.\n]{0,80}\b(correct|delete|remove|update|investigate|reinvestigate|amend|block)/i.test(t),
    fix: "Ask plainly: \"Please investigate this item and correct it or remove it.\"",
  },
  {
    id: "enclosures",
    label: "Copies of your proof, listed",
    test: (t) => /\b(enclos(ed|ure|ures|ing)|attached|attaching|copy of|copies of)\b/i.test(t),
    fix: "Enclose copies of what shows the error (a statement, a payment record, a letter from the creditor) and list them at the end under \"Enclosures\".",
  },
];

/** Lines that are known to hurt a dispute or that say something untrue. */
const FLAGS = [
  {
    id: "section-609",
    test: (t) => anySentence(t, /\b(609|1681g)\b/i, /\b(delet|remov|verif|validat|original|contract|signature|proof)/i),
    note: "Section 609 of the Fair Credit Reporting Act (15 U.S.C. § 1681g) is your right to see what is in your file. It is not a right to have items deleted. The dispute right is section 611 (15 U.S.C. § 1681i).",
  },
  {
    id: "blanket-dispute",
    test: (t) => /\b(all|every|each) (of the )?(negative|derogatory|adverse|late|collection|listed|following|above)? ?(items|accounts|entries|marks|inquiries)\b[^.\n]{0,60}\b(inaccurate|incorrect|not mine|remove|delete|unverif)/i.test(t),
    note: "Dispute the specific items that are wrong, each with its reason. A bureau can decline a dispute it finds frivolous or irrelevant, for example one with no detail (15 U.S.C. § 1681i(a)(3)).",
  },
  {
    id: "accurate-item",
    test: (t) => /\b(i know|i admit|i realize|although|even though|while)\b[^.\n]{0,60}\b(i was late|i paid late|i did pay late|i owe|i did owe|the (late payment|balance|item) is (accurate|correct)|it is accurate|it is correct)\b/i.test(t),
    note: "This line says the item is accurate. A dispute is for errors: accurate information can stay on your report. For a late payment you did make late, a goodwill letter to the lender is the honest route.",
  },
  {
    id: "original-contract",
    test: (t) => BUREAU.test(t) && /\b(original (signed )?(contract|agreement|application)|wet[- ]?ink|wet signature)\b/i.test(t),
    note: "A credit bureau does not hold your original signed contract, so asking it for one does not help the dispute. Ask the bureau to investigate the specific error instead.",
  },
  {
    id: "pseudo-legal",
    test: (t) => /\b(ucc|uniform commercial code|secured party|sovereign citizen|copyright(ed)? (of )?my name|without prejudice|1681s-2\(b\) violation|metro ?2 (compliance|format))\b/i.test(t),
    note: "This line comes from copy-and-paste templates, not from the dispute process. The bureau checks whether the item is accurate; say what is wrong with the item itself.",
  },
  {
    id: "fdcpa-to-bureau",
    test: (t) => BUREAU.test(t) && /\b(1692g|debt validation|validate (this|the) debt|fdcpa)\b/i.test(t),
    note: "Debt validation (15 U.S.C. § 1692g) is a request you send to the debt collector, within 30 days of its first notice, not to a credit bureau. To a bureau, dispute the item as inaccurate.",
  },
  {
    id: "originals",
    test: (t) => /\b(enclos\w*|attach\w*|send(ing)?)\b[^.\n]{0,40}\boriginals?\b/i.test(t) && !/\bnot (the )?originals?\b/i.test(t),
    note: "Send copies, never originals. The FTC's sample letter says the same.",
  },
];

/** Tone: how the letter reads to the person who opens it. Warnings, never a fail on their own. */
const TONE = [
  {
    id: "capitals",
    test: (t) => { const letters = t.replace(/[^A-Za-z]/g, ""); const caps = t.replace(/[^A-Z]/g, ""); return letters.length >= 80 && caps.length / letters.length > 0.35; },
    note: "Large stretches in capitals read as shouting. Normal sentence case is easier to read and to act on.",
  },
  {
    id: "exclamation",
    test: (t) => (t.match(/!/g) || []).length >= 2,
    note: "Several exclamation marks. A calm, factual letter is easier to act on.",
  },
  {
    id: "threats",
    test: (t) => /\b(sue|suing|lawsuit|take you to court|legal action|my (attorney|lawyer) will|report you to)\b/i.test(t),
    note: "Threats do not change how a dispute is handled: the bureau checks the facts. Keep the letter to the facts and your request.",
  },
  {
    id: "insults",
    test: (t) => /\b(scam(mers?)?|crooks?|idiots?|incompetent|criminals?|liars?|thie(f|ves))\b/i.test(t),
    note: "Name-calling makes the letter harder to act on. Describe the error, not the company.",
  },
  {
    id: "too-long",
    test: (t, words) => words > 700,
    note: "Long letters are hard to check. One page, one item per paragraph, reads best.",
  },
];

/** The optional law line: right when cited, quietly fine when absent. */
function lawCheck(t) {
  const fcraDispute = /\b(1681i|section 611|fcra|fair credit reporting act)\b/i.test(t);
  const furnisher = /\b(1681s-2|section 623|1022\.43)\b/i.test(t);
  if (FLAGS[0].test(t)) return { ok: false, note: "Section 609 is cited as a reason to delete or verify. See the red flag below: the dispute right is section 611 (15 U.S.C. § 1681i)." };
  if (fcraDispute || furnisher) return { ok: true, note: furnisher && !BUREAU.test(t) ? "You cite the direct-dispute rule for the company that reported the item (15 U.S.C. § 1681s-2(a)(8)). That fits a letter to the lender or collector." : "You cite the Fair Credit Reporting Act. The bureau dispute right is section 611 (15 U.S.C. § 1681i)." };
  return { ok: true, optional: true, note: "No law cited. That is fine: the FTC's sample letter cites none. If you add one, the bureau dispute right is section 611 of the Fair Credit Reporting Act (15 U.S.C. § 1681i)." };
}

export const GRADES = {
  empty: { label: "Paste your letter", summary: `Paste the whole letter, from your name and address to your signature (at least ${MIN_WORDS} words).` },
  ready: { label: "Ready to mail", summary: "Every part a dispute letter needs is there, and nothing in it is known to hurt a dispute. A complete letter is not a promise of any result: the bureau checks the facts." },
  close: { label: "Close: a few fixes", summary: "Most parts are there. Make the fixes below before you mail it." },
  work: { label: "Needs work before you mail it", summary: "Parts are missing or a line works against you. Each fix below says what to change." },
};

/**
 * Grade a pasted letter. Pure: same text in, same result out; nothing is kept.
 * @returns {{grade: keyof typeof GRADES, label: string, summary: string, words: number,
 *   parts: {id: string, label: string, ok: boolean, fix: string}[], law: {ok: boolean, optional?: boolean, note: string},
 *   flags: {id: string, note: string}[], tone: {id: string, note: string}[], tips: {id: string, note: string}[]}}
 */
export function checkLetter(input) {
  const text = String(input ?? "").replace(/\r\n?/g, "\n").slice(0, 40000);
  const words = (text.match(/[A-Za-z0-9][A-Za-z0-9'’.-]*/g) || []).length;
  if (words < MIN_WORDS) return { grade: "empty", ...GRADES.empty, words, parts: [], law: { ok: true, optional: true, note: "" }, flags: [], tone: [], tips: [] };
  const parts = PARTS.map((p) => ({ id: p.id, label: p.label, ok: !!p.test(text), fix: p.fix }));
  const law = lawCheck(text);
  const flags = FLAGS.filter((f) => f.test(text)).map(({ id, note }) => ({ id, note }));
  const tone = TONE.filter((x) => x.test(text, words)).map(({ id, note }) => ({ id, note }));
  const tips = [];
  if (/\b(identity theft|stolen identity|fraudulent(ly)? (opened )?account)\b/i.test(text) && !/\b(identitytheft\.gov|identity theft report|ftc report|police report)\b/i.test(text)) {
    tips.push({ id: "identity-theft-report", note: "If the account came from identity theft, attach your Identity Theft Report from IdentityTheft.gov. The law gives identity theft victims a separate right to have the item blocked (15 U.S.C. § 1681c-2), and that report is how it starts." });
  }
  if (!BUREAU.test(text)) tips.push({ id: "no-bureau", note: "We did not find Equifax, Experian or TransUnion in the letter. If it goes to a bureau, address it to that bureau's dispute address. If it goes to the lender or collector, that is a direct dispute and fits too." });
  const missing = parts.filter((p) => !p.ok).length;
  const grade = flags.length || missing > 2 ? "work" : missing || !law.ok ? "close" : "ready";
  // A count first, so a stressed reader on a phone knows how much is left before the list.
  const fixes = missing + (law.ok ? 0 : 1) + flags.length; // one per line marked ! or × on screen
  const summary = grade === "ready" ? GRADES.ready.summary : `${fixes} ${fixes === 1 ? "thing" : "things"} to fix, each with what to change, below.`;
  return { grade, ...GRADES[grade], summary, fixes, words, parts, law, flags, tone, tips };
}
