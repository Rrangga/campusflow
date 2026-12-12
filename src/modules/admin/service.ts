import { count, eq, sql } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import { surveyPrompts, surveyResponses, surveys } from '../../db/schema.js';

/** Persentase dengan 1 angka desimal; 0 bila penyebut 0. */
export const percent = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

export interface SurveyCounts {
  shown: number;
  completed: number;
  dismissed: number;
  snoozed: number;
  responseRate: number;
}

/** Hitungan prompt/jawaban sebuah formulir. "Tampil" = user yang pernah melihat popup/formulir. */
export async function surveyCounts(surveyId: string): Promise<SurveyCounts> {
  const db = getDb();
  const [p] = await db
    .select({
      shown: sql<number>`count(*) filter (where ${surveyPrompts.shownCount} > 0)::int`,
      dismissed: sql<number>`count(*) filter (where ${surveyPrompts.status} = 'dismissed')::int`,
      snoozed: sql<number>`count(*) filter (where ${surveyPrompts.status} = 'snoozed')::int`,
    })
    .from(surveyPrompts)
    .where(eq(surveyPrompts.surveyId, surveyId));
  const [r] = await db
    .select({ n: count() })
    .from(surveyResponses)
    .where(eq(surveyResponses.surveyId, surveyId));
  const completed = r?.n ?? 0;
  const shown = Math.max(p?.shown ?? 0, completed);
  return {
    shown,
    completed,
    dismissed: p?.dismissed ?? 0,
    snoozed: p?.snoozed ?? 0,
    responseRate: percent(completed, shown),
  };
}

/** Ringkasan panel peneliti: hanya angka formulir, tanpa data pengguna. */
export async function adminStats() {
  const db = getDb();
  const [forms] = await db.select({ n: count() }).from(surveys);
  const [responses] = await db.select({ n: count() }).from(surveyResponses);
  const [survey] = await db
    .select({ id: surveys.id, title: surveys.title })
    .from(surveys)
    .where(eq(surveys.isActive, true))
    .limit(1);
  let activeSurvey = null;
  if (survey) {
    const c = await surveyCounts(survey.id);
    activeSurvey = { ...survey, responses: c.completed, responseRate: c.responseRate };
  }
  return { surveys: forms?.n ?? 0, responses: responses?.n ?? 0, activeSurvey };
}
