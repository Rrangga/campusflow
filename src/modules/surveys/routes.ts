import { Router } from 'express';
import { attachment, slugify, toCsv } from '../../lib/csv.js';
import { requireUuid } from '../../lib/ids.js';
import { localDateString } from '../../lib/time.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import {
  createSurveySchema,
  exportQuery,
  listResponsesQuery,
  promptActionSchema,
  submitResponseSchema,
  updateSurveySchema,
} from './schemas.js';
import {
  activateSurvey,
  createSurvey,
  deactivateSurvey,
  deleteResponse,
  deleteSurvey,
  duplicateSurvey,
  exportRows,
  getActiveForUser,
  getResponse,
  getSurvey,
  listResponses,
  listSurveys,
  recordPrompt,
  RESPONSE_NOT_FOUND,
  submitResponse,
  SURVEY_NOT_FOUND,
  surveySummary,
  updateSurvey,
} from './service.js';

/** Endpoint mahasiswa: formulir aktif, status popup, kirim jawaban. */
export function surveyRouter(): Router {
  const router = Router();
  router.use('/survey', requireAuth);

  router.get('/survey/active', async (req, res) => {
    res.json(await getActiveForUser(currentUser(req)));
  });

  router.post('/survey/:id/prompt', async (req, res) => {
    const id = requireUuid(req.params.id, SURVEY_NOT_FOUND);
    const { action } = parseOrThrow(promptActionSchema, req.body);
    res.json({ prompt: await recordPrompt(currentUser(req), id, action) });
  });

  router.post('/survey/:id/responses', async (req, res) => {
    const id = requireUuid(req.params.id, SURVEY_NOT_FOUND);
    const input = parseOrThrow(submitResponseSchema, req.body);
    res.status(201).json({ response: await submitResponse(currentUser(req), id, input) });
  });

  return router;
}

/** Endpoint admin formulir. Dipasang SETELAH adminGuard (requireAuth + requireAdmin). */
export function surveysAdminRouter(): Router {
  const router = Router();
  const sid = (v: unknown) => requireUuid(v, SURVEY_NOT_FOUND);
  const rid = (v: unknown) => requireUuid(v, RESPONSE_NOT_FOUND);

  router.get('/admin/surveys', async (_req, res) => {
    res.json({ items: await listSurveys() });
  });

  router.post('/admin/surveys', async (req, res) => {
    const input = parseOrThrow(createSurveySchema, req.body);
    res.status(201).json({ survey: await createSurvey(currentUser(req).id, input) });
  });

  router.get('/admin/surveys/:id', async (req, res) => {
    res.json({ survey: await getSurvey(sid(req.params.id)) });
  });

  router.patch('/admin/surveys/:id', async (req, res) => {
    const id = sid(req.params.id);
    const input = parseOrThrow(updateSurveySchema, req.body);
    res.json({ survey: await updateSurvey(id, input) });
  });

  router.delete('/admin/surveys/:id', async (req, res) => {
    await deleteSurvey(sid(req.params.id), req.query.confirm === 'true');
    res.status(204).end();
  });

  router.post('/admin/surveys/:id/duplicate', async (req, res) => {
    res.status(201).json({ survey: await duplicateSurvey(currentUser(req).id, sid(req.params.id)) });
  });

  router.post('/admin/surveys/:id/activate', async (req, res) => {
    res.json({ survey: await activateSurvey(sid(req.params.id)) });
  });

  router.post('/admin/surveys/:id/deactivate', async (req, res) => {
    res.json({ survey: await deactivateSurvey(sid(req.params.id)) });
  });

  router.get('/admin/surveys/:id/summary', async (req, res) => {
    res.json(await surveySummary(sid(req.params.id)));
  });

  router.get('/admin/surveys/:id/responses', async (req, res) => {
    const id = sid(req.params.id);
    res.json(await listResponses(id, parseOrThrow(listResponsesQuery, req.query)));
  });

  router.get('/admin/surveys/:id/responses/:responseId', async (req, res) => {
    res.json({ response: await getResponse(sid(req.params.id), rid(req.params.responseId)) });
  });

  router.delete('/admin/surveys/:id/responses/:responseId', async (req, res) => {
    await deleteResponse(sid(req.params.id), rid(req.params.responseId));
    res.status(204).end();
  });

  router.get('/admin/surveys/:id/export.csv', async (req, res) => {
    const id = sid(req.params.id);
    const { anonymous } = parseOrThrow(exportQuery, req.query);
    const { survey, header, rows } = await exportRows(id, anonymous);
    const date = localDateString(new Date()).replaceAll('-', '');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', attachment(`formulir-${slugify(survey.title)}-${date}.csv`));
    res.send(toCsv(header, rows));
  });

  return router;
}
