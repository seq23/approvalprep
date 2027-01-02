import type { SavedLetter } from './letterStorage';
import { LETTERS, EXPLANATION_LETTERS } from './letters';
// @ts-ignore shared phone/website date calculation
import { answerDueDate } from '../../../src/lib/letterStudioCore.mjs';
// @ts-ignore shared website module is JavaScript
import { bureaus } from '../../../src/lib/letterStudioCore.mjs';
import { situations } from './studio';
import { studioSituationOf } from './studioDrafts';
/** What kind of letter it is ("Credit bureau dispute letter"), with no account or personal detail: names the PDF file. */
export function letterTypeName(kind: string): string {
  const studio = studioSituationOf(kind);
  if (studio) return situations.find(s => s.id === studio)?.label ?? 'Letter';
  return [...LETTERS, ...EXPLANATION_LETTERS].find(item => item.kind === kind)?.name ?? 'Letter';
}
/** A saved letter's name as she would say it: "Equifax · Sample account", never the stored id "equifax". */
export function letterTitle(letter: Pick<SavedLetter, 'kind' | 'answers'>): string {
  const studio = studioSituationOf(letter.kind);
  if (studio) return `${situations.find(s => s.id === studio)?.label ?? 'Letter'} · Letter Studio draft`;
  const bureau = (bureaus as { id: string; name: string }[]).find(b => b.id === letter.answers.bureau)?.name ?? letter.answers.bureau;
  return [bureau, letter.answers.account || [...LETTERS, ...EXPLANATION_LETTERS].find(item => item.kind === letter.kind)?.name || 'Saved letter'].filter(Boolean).join(' · ');
}
export const ANSWERS = ['Corrected', 'Verified', 'No answer', 'Other answer'] as const;
export type Answer = typeof ANSWERS[number];
/** Only a credit bureau has a legal 30-day duty to answer (15 U.S.C. 1681i), so only the bureau dispute
 * and its follow-up get an answer date; a letter to a landlord, lender or collector gets a plain reminder. */
export const ANSWER_DATE_KINDS: readonly string[] = ['bureau-dispute', 'follow-up'];
export const hasAnswerDate = (kind: string) => ANSWER_DATE_KINDS.includes(kind);
const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
export function dueDate(letter: SavedLetter): Date | null {
  if (!hasAnswerDate(letter.kind) || !letter.sentDate || !/^\d{4}-\d{2}-\d{2}$/.test(letter.sentDate)) return null;
  const date = new Date(`${letter.sentDate}T12:00:00`);
  return Number.isFinite(date.getTime()) ? answerDueDate(date) : null;
}
/** The date a bureau's answer is due for a letter mailed on `mailed` (the website's own 30-day rule). */
export const answerDue = (mailed = new Date()): Date => answerDueDate(mailed);
export const showDate = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
export function myLetters(letters: SavedLetter[], hasKit: boolean, today = new Date()) {
  const rows = letters.map(letter => {
    const due = dueDate(letter);
    const days = due ? dayNumber(due) - dayNumber(today) : null;
    const needsAnswer = hasKit && letter.status === 'sent' && days !== null && days <= 0;
    let sub = 'Draft · Continue writing';
    if (letter.status === 'sent') {
      sub = letter.sentDate ? `Sent · ${showDate(new Date(`${letter.sentDate}T12:00:00`))}` : 'Sent · Mailing date not entered';
      if (due) sub += hasKit
        ? ` · ${days! > 0 ? `Answer due in ${days} days` : days === 0 ? 'Answer due today' : `${-days!} days past the reminder date`}`
        // Free for everyone: once the date she was already shown has passed, her list asks about it. The day count stays the kit's.
        : days! < 0 ? ` · Did the bureau answer? The date was ${showDate(due)}` : ` · Answer date ${showDate(due)}`;
      else if (letter.reminderDate) sub += ` · Follow-up reminder ${showDate(new Date(`${letter.reminderDate}T12:00:00`))}`;
    }
    if (letter.status === 'answered') {
      const stamp = letter.answeredAt ? new Date(letter.answeredAt) : null;
      sub = `✓ Answered${stamp && Number.isFinite(stamp.getTime()) ? ` · ${showDate(stamp)}, ${stamp.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : ''}`;
    }
    return { letter, title: letterTitle(letter), sub, needsAnswer };
  });
  const count = rows.filter(row => row.needsAnswer).length;
  return { rows, summary: `${letters.length} ${letters.length === 1 ? 'letter' : 'letters'}${hasKit ? ` · ${count} ${count === 1 ? 'answer' : 'answers'} to check` : ''}` };
}
export function recordAnswer(letter: SavedLetter, answer: Answer, hasKit: boolean, now = new Date()): SavedLetter {
  if (!hasKit || letter.status !== 'sent' || !ANSWERS.includes(answer)) throw Error('ANSWER_RECORDING_UNAVAILABLE');
  return { ...letter, status: 'answered', answerNote: answer, answeredAt: now.toISOString() };
}
