// The free letter checker (dispute, goodwill, letter of explanation). It runs only in the reader's
// browser: this file is the whole grader, a pure function of the pasted text and the letter type. No network call, no storage, no model: the letter
// never leaves the page (scripts/validate/letter-check.mjs holds that, and the grading below).
//
// What it can and cannot do, said on the page too: it looks for the PARTS each type of letter needs
// (for a bureau dispute the FTC's sample dispute letter is the reference) and for lines that are
// known to work against the writer. Each flagged line is quoted back with why and a plain fix. It reads words, not meaning, so every finding is "we did not find",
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
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
// A line that is only a date (the letter's own date), e.g. "December 1, 2026", "12/01/2026", "Date: 1 Dec 2026".
const DATE_LINE = new RegExp(`^\\s*(?:date:?\\s*)?(?:${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+(?:19|20)\\d{2}|\\d{1,2}\\s+${MONTH},?\\s+(?:19|20)\\d{2}|\\d{1,2}[/.-]\\d{1,2}[/.-](?:19|20)?\\d{2}|(?:19|20)\\d{2}-\\d{2}-\\d{2})\\s*$`, "i");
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

const ACCOUNT = (t) => /\b(account|acct\.?)\s*(number|no\.?|#)?\s*:?\s*[x*•\d][x*•\d\s-]{2,}/i.test(t) || /\b(ending|ends) in\s*\d{3,4}\b/i.test(t) || /\b(account|acct\.?)\b[^\n.]{0,60}\d{4}/i.test(t);
// What happened, named: the life event behind a late payment or a credit problem. Words, not meaning:
// "some problems" names nothing, so it is not found (and the page says the check reads words).
const REASON = /\b(lost (my|our) (job|income)|laid off|lay-?off|furlough\w*|reduced hours|hours (were )?cut|pay cut|between jobs|unemploy\w*|hospital\w*|surgery|medical|illness|sick|injur\w*|accident|emergency|diagnos\w*|cancer|passed away|death|died|funeral|divorce\w*|separat(ed|ion)|moved|moving|relocat\w*|deploy\w*|military|natural disaster|hurricane|flood\w*|tornado|wildfire|house fire|pandemic|covid|bank (error|mistake)|(auto-?pay|automatic payment)\w* (failed|stopped|did not|didn't|was (off|turned off|cancel\w*))|forgot|never (got|received) the (bill|statement)|maternity|newborn|gave birth|caregiv\w*|caring for|identity theft|fraud\w*|stolen)\b/i;
const NAME_ADDRESS = {
  id: "name-address",
  label: "Your name and mailing address",
  test: (t) => senderAddressFound(t),
};
const DATED = {
  id: "date",
  label: "The date",
  test: (t) => t.split("\n").some((l) => DATE_LINE.test(l)),
  fix: "Put the date you mail it on its own line under your address, and keep a copy of the letter with that date.",
};

/** The parts each type of letter needs. Each test reads structure, never intent. */
const PARTS = {
  dispute: [
    { ...NAME_ADDRESS, fix: "Put your full name and mailing address at the top, with the ZIP code. The bureau uses them to find your file and to write back." },
    DATED,
    {
      id: "file-details",
      label: "Details that find your file",
      test: (t) => /\b(date of birth|birth ?date|d\.?o\.?b\.?|born on)\b/i.test(t) || /\b(social security|ssn|ss#)\b/i.test(t) || /\b\d{3}-\d{2}-\d{4}\b/.test(t),
      fix: "Add your date of birth and Social Security number. The bureaus ask for both so they can match the letter to your file.",
    },
    {
      id: "account",
      label: "The account you are disputing",
      test: ACCOUNT,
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
  ],
  goodwill: [
    { ...NAME_ADDRESS, fix: "Put your full name and mailing address at the top, with the ZIP code, so the lender can match the letter to you and write back." },
    DATED,
    {
      id: "account",
      label: "The account",
      test: ACCOUNT,
      fix: "Add the account number (the last four digits are enough), as it appears on your statement or report, so the lender finds the right account.",
    },
    {
      id: "reason",
      label: "What happened",
      test: (t) => REASON.test(t),
      fix: "Say in one or two plain sentences what caused the late payment, for example a hospital stay, a job loss or an autopay that failed after a bank change.",
    },
    {
      id: "record",
      label: "Your on-time record",
      test: (t) => anySentence(t, /\b(on[- ]time|never (been )?late|never missed|never (had|made) a late|good standing|every (month|payment)|paid (every|each) month)\b/i, /\b(since|every|years?|months?|always|before|history|record)\b/i),
      fix: "Show the payment was out of character: how long you paid on time before it, and that you have paid on time since (\"I have paid on time every month since May 2025\").",
    },
    {
      id: "ask",
      label: "What you are asking for",
      test: (t) => /\b(goodwill (adjustment|deletion|removal|gesture)|as a (courtesy|goodwill)|(remove|removing|delete|deleting|erase|erasing|take off|adjust|adjusting|forgive)\b[^.\n]{0,80}\b(late|mark|payment|report))/i.test(t),
      fix: "Ask plainly: \"As a courtesy, would you consider removing the late payment from [month, year] from my credit reports?\" A goodwill adjustment is the lender's choice.",
    },
  ],
  loe: [
    { ...NAME_ADDRESS, fix: "Put your full name and mailing address at the top, with the ZIP code, so the lender or landlord can match the letter to your application." },
    DATED,
    {
      id: "dates",
      label: "When it happened",
      test: (t) => {
        const body = t.split("\n").filter((l) => !DATE_LINE.test(l)).join("\n");
        return new RegExp(`\\b${MONTH}\\s+(\\d{1,2}(st|nd|rd|th)?,?\\s+)?(19|20)\\d{2}\\b|\\b\\d{1,2}\\/(\\d{1,2}\\/)?(19|20)?\\d{2}\\b|\\b(in|since|from|during|between|until|through|by|of) (19|20)\\d{2}\\b`, "i").test(body);
      },
      fix: "Say when it happened and when it was settled, with the month and year (\"The collection was reported in August 2024 and paid in full in March 2025\").",
    },
    {
      id: "explanation",
      label: "What happened, and why",
      test: (t) => REASON.test(t),
      fix: "Name the event in one or two plain sentences (a job loss, a medical bill, a move) and how it led to the item you are explaining.",
    },
    {
      id: "now",
      label: "Where things stand now",
      test: (t) => /\b(now|since then|ever since|today|currently|resolved|no longer|back on track|paid (it |the \w+ )?(off|in full)|has been (paid|current|resolved|stable)|have (been )?(paid|current|stable|employed|working))\b/i.test(t),
      fix: "Close with where things stand today: the item is paid or resolved, and what has been steady since (\"Since then I have paid every bill on time\").",
    },
  ],
};

/** Lines that are known to hurt the letter or that say something untrue. Each is quoted back. */
const FLAGS = [
  {
    id: "section-609",
    types: ["dispute", "goodwill"],
    line: (s) => /\b(609|1681g)\b/i.test(s) && /\b(delet|remov|verif|validat|original|contract|signature|proof)/i.test(s),
    note: "Section 609 of the Fair Credit Reporting Act (15 U.S.C. § 1681g) is your right to see what is in your file. It is not a right to have items deleted. The dispute right is section 611 (15 U.S.C. § 1681i).",
    fix: "Take out the 609 line. If you cite a law in a dispute, cite section 611 and say what is wrong with the item.",
  },
  {
    id: "blanket-dispute",
    types: ["dispute"],
    line: (s) => /\b(all|every|each) (of the )?(negative|derogatory|adverse|late|collection|listed|following|above)? ?(items|accounts|entries|marks|inquiries)\b[^.\n]{0,60}\b(inaccurate|incorrect|not mine|remove|delete|unverif)/i.test(s),
    note: "A bureau can decline a dispute it finds frivolous or irrelevant, for example one with no detail (15 U.S.C. § 1681i(a)(3)).",
    fix: "Name each item that is wrong, one per paragraph, each with what is wrong and what it should say.",
  },
  {
    id: "accurate-item",
    types: ["dispute"],
    line: (s) => /\b(i know|i admit|i realize|although|even though|while)\b[^.\n]{0,60}\b(i was late|i paid late|i did pay late|i (still |do )?owe|i did owe|the (late payment|balance|item) is (accurate|correct)|it is accurate|it is correct)\b/i.test(s),
    note: "This line admits the debt or says the item is accurate. A dispute is for errors: accurate information can stay on your report. For a late payment you did make late, a goodwill letter to the lender is the honest route.",
    fix: "Take this line out and say what is wrong with the item instead. If nothing is wrong, write a goodwill letter to the lender.",
  },
  {
    id: "owes-debt",
    types: ["goodwill"],
    line: (s) => /\bi (know|admit|realize|understand|acknowledge) (that )?i (still |do )?owe\b/i.test(s) || /\bi (still |do )?owe (this|the|that|it|a|money)\b/i.test(s) || /\b(the|this) debt is (mine|valid)\b/i.test(s),
    note: "This line admits the debt. A goodwill letter is for an account you have paid or brought current; for an old unpaid debt, a written admission can restart the time a collector has to sue in some states (CFPB).",
    fix: "Say where the account stands now instead, for example \"The account has been current since May 2025\" or \"I paid the balance in full in June 2025\".",
  },
  {
    id: "original-contract",
    types: ["dispute"],
    when: (t) => BUREAU.test(t),
    line: (s) => /\b(original (signed )?(contract|agreement|application)|wet[- ]?ink|wet signature)\b/i.test(s),
    note: "A credit bureau does not hold your original signed contract, so asking it for one does not help the dispute.",
    fix: "Ask the bureau to investigate the specific error instead.",
  },
  {
    id: "pseudo-legal",
    types: ["dispute", "goodwill", "loe"],
    line: (s) => /\b(ucc|uniform commercial code|secured party|sovereign citizen|copyright(ed)? (of )?my name|without prejudice|1681s-2\(b\) violation|metro ?2 (compliance|format))\b/i.test(s),
    note: "This line comes from copy-and-paste templates. The person reading the letter checks the facts, not legal-sounding phrases.",
    fix: "Take it out and say the facts about the item itself.",
  },
  {
    id: "fdcpa-to-bureau",
    types: ["dispute"],
    when: (t) => BUREAU.test(t),
    line: (s) => /\b(1692g|debt validation|validate (this|the) debt|fdcpa)\b/i.test(s),
    note: "Debt validation (15 U.S.C. § 1692g) is a request you send to the debt collector, within 30 days of its first notice, not to a credit bureau.",
    fix: "To a bureau, dispute the item as inaccurate. Send a validation request to the collector separately.",
  },
  {
    id: "pay-for-delete",
    types: ["dispute", "goodwill"],
    line: (s) => /\bpay[- ]for[- ]delet/i.test(s) || /\b(pay|paying|payment|settle|settling)\b[^.\n]{0,60}\b(if|in exchange|provided|on (the )?condition|as long as|once)\b[^.\n]{0,60}\b(delete|deleted|deletion|remove|removed|removal)\b/i.test(s),
    note: "An offer to pay only if the item comes off is a deal the company is free to refuse, and the reporting rules ask companies to report accurately. It also mixes two letters into one.",
    fix: "Take the offer out of this letter. If you want to settle a debt, write to the collector on its own and get the terms in writing before you pay. If the debt is old, check its age and your state’s time limit first: in some states paying part of it, or admitting you owe it, can restart the time a collector has to sue (CFPB).",
  },
  {
    id: "score-ask",
    types: ["dispute", "goodwill", "loe"],
    line: (s) => /\b(my|the|our) (credit |fico )?score\b[^.\n]{0,30}\b(up|back|higher|raised|increased|improved|restored)\b/i.test(s) || /\b(raise|increase|improve|boost|restore|bump up|fix|repair)\b[^.\n]{0,30}\b(credit |fico )?score\b/i.test(s),
    note: "No bureau, lender or landlord sets your score from a letter: a bureau or lender corrects what is reported, and a landlord or lender decides on the application. Asking for a score change does not help the letter.",
    fix: "Leave the score out. Ask for the item itself: investigated and corrected (dispute), removed as a courtesy (goodwill), or your application considered (explanation).",
  },
  {
    id: "originals",
    types: ["dispute", "goodwill", "loe"],
    when: (t) => !/\bnot (the )?originals?\b/i.test(t),
    line: (s) => /\b(enclos\w*|attach\w*|send(ing)?)\b[^.\n]{0,40}\boriginals?\b/i.test(s),
    note: "Originals can be lost in the mail and are rarely returned. The FTC's sample letter says to send copies.",
    fix: "Send copies, never originals, and keep the originals yourself.",
  },
];

/** Tone: how the letter reads to the person who opens it. Warnings, never a fail on their own. */
const TONE = [
  {
    id: "capitals",
    when: (t) => { const letters = t.replace(/[^A-Za-z]/g, ""); const caps = t.replace(/[^A-Z]/g, ""); return letters.length >= 80 && caps.length / letters.length > 0.35; },
    note: "Large stretches in capitals read as shouting. Normal sentence case is easier to read and to act on.",
  },
  {
    id: "exclamation",
    when: (t) => (t.match(/!/g) || []).length >= 2,
    line: (s) => s.includes("!"),
    note: "Several exclamation marks. A calm, factual letter is easier to act on.",
  },
  {
    id: "threats",
    line: (s) => /\b(sue|suing|lawsuit|take you to court|legal action|my (attorney|lawyer) will|report you to)\b/i.test(s),
    note: "Threats do not change how the letter is handled: the reader checks the facts. Keep the letter to the facts and your request.",
  },
  {
    id: "demands",
    line: (s) => /\b(i demand|we demand|you must|you are required to|you have no choice|immediately or|or else)\b/i.test(s),
    note: "Demands make a reader defensive. A plain request (\"Please investigate\", \"Would you consider\") gets the same result with less friction.",
  },
  {
    id: "insults",
    line: (s) => /\b(scam(mers?)?|crooks?|idiots?|incompetent|criminals?|liars?|thie(f|ves))\b/i.test(s),
    note: "Name-calling makes the letter harder to act on. Describe what happened, not the company.",
  },
  {
    id: "too-long",
    when: (t, words, type) => words > (type === "dispute" ? 700 : 450),
    note: "Long letters are hard to read. One page, one point per paragraph, reads best.",
  },
];

const clip = (s) => (s.length > 220 ? `${s.slice(0, 217).trimEnd()}…` : s);
/** A rule fires when its whole-letter test (if any) holds and, if it reads lines, a sentence matches; the sentence is quoted. */
function fire(rule, text, list, words, type) {
  if (rule.when && !rule.when(text, words, type)) return null;
  if (!rule.line) return { id: rule.id, note: rule.note, ...(rule.fix ? { fix: rule.fix } : {}) };
  const hit = list.find((s) => rule.line(s));
  return hit ? { id: rule.id, quote: clip(hit), note: rule.note, ...(rule.fix ? { fix: rule.fix } : {}) } : null;
}

/** The optional law line (dispute only): right when cited, quietly fine when absent. */
function lawCheck(t) {
  const fcraDispute = /\b(1681i|section 611|fcra|fair credit reporting act)\b/i.test(t);
  const furnisher = /\b(1681s-2|section 623|1022\.43)\b/i.test(t);
  if (sentences(t).some(FLAGS[0].line)) return { ok: false, note: "Section 609 is cited as a reason to delete or verify. See the red flag below: the dispute right is section 611 (15 U.S.C. § 1681i)." };
  if (fcraDispute || furnisher) return { ok: true, note: furnisher && !BUREAU.test(t) ? "You cite the direct-dispute rule for the company that reported the item (15 U.S.C. § 1681s-2(a)(8)). That fits a letter to the lender or collector." : "You cite the Fair Credit Reporting Act. The bureau dispute right is section 611 (15 U.S.C. § 1681i)." };
  return { ok: true, optional: true, note: "No law cited. That is fine: the FTC's sample letter cites none. If you add one, the bureau dispute right is section 611 of the Fair Credit Reporting Act (15 U.S.C. § 1681i)." };
}

/** The three letter types the checker reads. `noun` finishes "The parts a … needs". */
export const LETTER_TYPES = {
  dispute: { label: "Dispute letter", noun: "dispute letter", hint: "to a credit bureau or the company that reported an item you say is wrong" },
  goodwill: { label: "Goodwill letter", noun: "goodwill letter", hint: "to a lender, asking it to remove a late payment you did make, as a courtesy" },
  loe: { label: "Letter of explanation", noun: "letter of explanation", hint: "to a lender or landlord, explaining something on your report or application" },
};
const READY = {
  dispute: "Every part a dispute letter needs is there, and nothing in it is known to hurt a dispute. A complete letter is not a promise of any result: the bureau checks the facts.",
  goodwill: "Every part a goodwill letter needs is there, and nothing in it is known to work against you. A complete letter is not a promise of any result: a goodwill adjustment is the lender's choice.",
  loe: "Every part a letter of explanation needs is there, and nothing in it is known to work against you. A complete letter is not a promise of any result: the lender or landlord decides.",
};

export const GRADES = {
  empty: { label: "Paste your letter", summary: `Paste the whole letter, from your name and address to your signature (at least ${MIN_WORDS} words).` },
  ready: { label: "Ready to mail", summary: READY.dispute },
  close: { label: "Close: a few fixes", summary: "Most parts are there. Make the fixes below before you mail it." },
  work: { label: "Needs work before you mail it", summary: "Parts are missing or a line works against you. Each fix below says what to change." },
};

/**
 * Grade a pasted letter of one type ("dispute" when the type is unknown). Pure: same text in, same
 * result out; nothing is kept.
 * @returns {{type: keyof typeof LETTER_TYPES, grade: keyof typeof GRADES, label: string, summary: string, words: number,
 *   parts: {id: string, label: string, ok: boolean, fix: string}[], law: {ok: boolean, optional?: boolean, note: string} | null,
 *   flags: {id: string, quote?: string, note: string, fix: string}[], tone: {id: string, quote?: string, note: string}[], tips: {id: string, note: string}[]}}
 */
export function checkLetter(input, letterType = "dispute") {
  const type = Object.hasOwn(LETTER_TYPES, letterType) ? letterType : "dispute";
  const text = String(input ?? "").replace(/\r\n?/g, "\n").slice(0, 40000);
  const words = (text.match(/[A-Za-z0-9][A-Za-z0-9'’.-]*/g) || []).length;
  if (words < MIN_WORDS) return { type, grade: "empty", ...GRADES.empty, words, parts: [], law: null, flags: [], tone: [], tips: [] };
  const list = sentences(text);
  const parts = PARTS[type].map((p) => ({ id: p.id, label: p.label, ok: !!p.test(text), fix: p.fix }));
  const law = type === "dispute" ? lawCheck(text) : null;
  const flags = FLAGS.filter((f) => f.types.includes(type)).map((f) => fire(f, text, list, words, type)).filter(Boolean);
  const tone = TONE.map((x) => fire(x, text, list, words, type)).filter(Boolean);
  const tips = [];
  const enclosed = /\b(enclos(ed|ure|ures|ing)|attached|attaching|copy of|copies of)\b/i.test(text);
  if (type === "dispute") {
    if (/\b(identity theft|stolen identity|fraudulent(ly)? (opened )?account)\b/i.test(text) && !/\b(identitytheft\.gov|identity theft report|ftc report|police report)\b/i.test(text)) {
      tips.push({ id: "identity-theft-report", note: "If the account came from identity theft, attach your Identity Theft Report from IdentityTheft.gov. The law gives identity theft victims a separate right to have the item blocked (15 U.S.C. § 1681c-2), and that report is how it starts." });
    }
    if (/\b(denied|declined|turned down|rejected)\b/i.test(text)) tips.push({ id: "denied-free-report", note: "Turned down for a card, loan or lease? The denial notice names the credit bureau the company used. You can ask that bureau for a free copy of your report within 60 days of the notice (15 U.S.C. § 1681j(b)) and dispute with that bureau first." });
    if (!BUREAU.test(text)) tips.push({ id: "no-bureau", note: "We did not find Equifax, Experian or TransUnion in the letter. If it goes to a bureau, address it to that bureau's dispute address. If it goes to the lender or collector, that is a direct dispute and fits too." });
  }
  if (type === "goodwill" && BUREAU.test(text)) tips.push({ id: "goodwill-to-lender", note: "If this letter is addressed to Equifax, Experian or TransUnion: goodwill adjustments are made by the lender that reported the late payment, not by the bureaus. Send it to the lender's customer service or executive office address." });
  if (type === "loe" && /\b(landlord|apartments?|lease|leasing|rental|rent|tenant|property manag\w*)\b/i.test(text) && !enclosed) tips.push({ id: "renter-proof", note: "Landlords look for proof they can check. Enclose copies of what backs the letter up: a paid-in-full letter, recent pay stubs, or rent receipts or a bank statement showing rent paid on time." });
  const missing = parts.filter((p) => !p.ok).length;
  const lawOk = !law || law.ok;
  const grade = flags.length || missing > 2 ? "work" : missing || !lawOk ? "close" : "ready";
  // A count first, so a stressed reader on a phone knows how much is left before the list.
  const fixes = missing + (lawOk ? 0 : 1) + flags.length; // one per line marked ! or × on screen
  const summary = grade === "ready" ? READY[type] : `${fixes} ${fixes === 1 ? "thing" : "things"} to fix, each with what to change, below.`;
  return { type, grade, ...GRADES[grade], summary, fixes, words, parts, law, flags, tone, tips };
}
