import { Router } from 'express';
import { attachment, slugify, toCsv } from '../../lib/csv.js';
import { requireUuid } from '../../lib/ids.js';
import { localDateString } from '../../lib/time.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser } from '../../middleware/auth.js';
import { createAssignmentSchema, previewSchema, updateAssignmentSchema } from './schemas.js';
import {
  ASSIGNMENT_NOT_FOUND,
  createAssignment,
  deleteAssignment,
  getAssignment,
  listAssignments,
  previewRecipients,
  recapRows,
  updateAssignment,
} from './service.js';

/** Endpoint admin penugasan. Dipasang SETELAH adminGuard (requireAuth + requireAdmin). */
export function assignmentsAdminRouter(): Router {
  const router = Router();

  router.post('/admin/assignments/preview', async (req, res) => {
    const { target } = parseOrThrow(previewSchema, req.body);
    res.json({ recipients: await previewRecipients(target) });
  });

  router.get('/admin/assignments', async (_req, res) => {
    res.json({ items: await listAssignments() });
  });

  router.post('/admin/assignments', async (req, res) => {
    const input = parseOrThrow(createAssignmentSchema, req.body);
    const { assignment, recipients } = await createAssignment(currentUser(req).id, input, req.log);
    const { assignment: dto } = await getAssignment(assignment.id);
    res.status(201).json({ assignment: dto, recipients });
  });

  router.get('/admin/assignments/:id', async (req, res) => {
    res.json(await getAssignment(requireUuid(req.params.id, ASSIGNMENT_NOT_FOUND)));
  });

  router.patch('/admin/assignments/:id', async (req, res) => {
    const id = requireUuid(req.params.id, ASSIGNMENT_NOT_FOUND);
    const input = parseOrThrow(updateAssignmentSchema, req.body);
    res.json({ assignment: await updateAssignment(id, input) });
  });

  router.delete('/admin/assignments/:id', async (req, res) => {
    await deleteAssignment(requireUuid(req.params.id, ASSIGNMENT_NOT_FOUND));
    res.status(204).end();
  });

  router.get('/admin/assignments/:id/export.csv', async (req, res) => {
    const { assignment, header, rows } = await recapRows(requireUuid(req.params.id, ASSIGNMENT_NOT_FOUND));
    const date = localDateString(new Date()).replaceAll('-', '');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', attachment(`penugasan-${slugify(assignment.title)}-${date}.csv`));
    res.send(toCsv(header, rows));
  });

  return router;
}
