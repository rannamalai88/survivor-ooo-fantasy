// ============================================================
// End-of-season exit survey: the questions, shared by the form
// (/survey), the API that stores answers (/api/survey) and the
// commissioner's results view (Admin → Survey).
//
// Answers are stored as one jsonb object per manager per season in
// exit_survey_responses, keyed by question id. Editing the wording is
// safe; changing an id orphans answers already given.
// ============================================================

export type SurveyQuestion =
  | { id: string; label: string; type: 'short' | 'long'; placeholder?: string }
  | { id: string; label: string; type: 'scale'; min: number; max: number; low: string; high: string }
  | { id: string; label: string; type: 'choice'; options: string[] }
  /** Pick another manager from the league (stored as their name). */
  | { id: string; label: string; type: 'manager' };

export interface SurveySection { id: string; title: string; intro: string; questions: SurveyQuestion[] }

export const SURVEY_INTRO = 'Would love your feedback from this season and ideas to continue to make this fun.';

export const SURVEY_SECTIONS: SurveySection[] = [
  {
    id: 'overall', title: 'Overall thoughts', intro: 'Quick reactions.',
    questions: [
      { id: 'liked_most', label: 'What did you like MOST from this season of Fantasy?', type: 'short' },
      { id: 'liked_least', label: 'What did you like LEAST from this season of Fantasy?', type: 'short' },
      { id: 'right_winner', label: 'Did Fantasy produce the right winner? If not, who should have won?', type: 'short' },
      { id: 'rate_show', label: 'How would you rate this season of Survivor (the show)?', type: 'scale', min: 1, max: 10, low: 'Low', high: 'High' },
      { id: 'rate_fantasy', label: 'How would you rate this season of Survivor Fantasy (our game)?', type: 'scale', min: 1, max: 10, low: 'Low', high: 'High' },
    ],
  },
  {
    id: 'detail', title: 'Detailed feedback', intro: "Would love the more detailed feedback. Don't feel obligated to fill it all out, but I read and consider them all.",
    questions: [
      { id: 'fb_fantasy', label: 'Fantasy Game: feedback?', type: 'long' },
      { id: 'fb_pool', label: 'Survivor Pool: feedback?', type: 'long' },
      { id: 'fb_quinfecta', label: 'Quinfecta: feedback?', type: 'long' },
      { id: 'fb_chips', label: 'Chips: feedback?', type: 'long' },
      { id: 'fb_website', label: 'Website: feedback?', type: 'long' },
      { id: 'fb_other', label: 'Anything else you need to get off your chest?', type: 'long' },
    ],
  },
  {
    id: 'extras', title: 'Extras', intro: 'Just for fun.',
    questions: [
      { id: 'rival', label: 'Whom do you consider as your biggest rival in Fantasy?', type: 'manager' },
      { id: 'want_win', label: 'Other than yourself, whom would you like to see WIN next season at Fantasy?', type: 'manager' },
      { id: 'want_lose', label: 'Whom would you like to see LOSE next season at Fantasy?', type: 'manager' },
      { id: 'invite', label: 'Should we invite anyone else?', type: 'short' },
      { id: 'buy_in', label: 'Should buy-ins go up?', type: 'choice', options: ['$20/person (current)', '$30/person', '$50/person', '$100/person'] },
      { id: 'excited_show', label: 'How excited are you about the next season of Survivor (the show)?', type: 'scale', min: 1, max: 5, low: 'Low', high: 'High' },
      { id: 'excited_fantasy', label: 'How excited are you about the next season of Survivor Fantasy (our game)?', type: 'scale', min: 1, max: 5, low: 'Low', high: 'High' },
    ],
  },
];

export const SURVEY_QUESTIONS: SurveyQuestion[] = SURVEY_SECTIONS.flatMap(s => s.questions);
export const SURVEY_TEXT_LIMIT = 4000;

export type SurveyAnswers = Record<string, string | number>;

/**
 * Keep only known questions with valid values: text trimmed and capped, scales
 * as whole numbers in range, choices from the list. `managerNames` limits the
 * "pick a manager" answers to real managers. Empty answers are dropped.
 */
export function cleanSurveyAnswers(raw: unknown, managerNames: string[]): SurveyAnswers {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: SurveyAnswers = {};
  for (const q of SURVEY_QUESTIONS) {
    const v = input[q.id];
    if (q.type === 'scale') {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
      if (Number.isInteger(n) && n >= q.min && n <= q.max) out[q.id] = n;
    } else if (typeof v === 'string') {
      const text = v.trim().slice(0, SURVEY_TEXT_LIMIT);
      if (!text) continue;
      if (q.type === 'choice' && !q.options.includes(text)) continue;
      if (q.type === 'manager' && !managerNames.includes(text)) continue;
      out[q.id] = text;
    }
  }
  return out;
}
