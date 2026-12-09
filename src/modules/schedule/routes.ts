import { Router } from 'express';
import { requireUuid } from '../../lib/ids.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import {
  createSchedule,
  createScheduleSchema,
  deleteSchedule,
  getSchedule,
  listSchedule,
  listScheduleQuery,
  SCHEDULE_NOT_FOUND,
  todaySchedule,
  toScheduleDto,
  updateSchedule,
  updateScheduleSchema,
} from './service.js';

export function scheduleRouter(): Router {
  const router = Router();
  router.use('/schedule', requireAuth);

  router.get('/schedule', async (req, res) => {
    const { day } = parseOrThrow(listScheduleQuery, req.query);
    const rows = await listSchedule(currentUser(req).id, day);
    res.json({ schedule: rows.map(toScheduleDto) });
  });

  router.get('/schedule/today', async (req, res) => {
    const user = currentUser(req);
    res.json(await todaySchedule(user.id, user.timezone));
  });

  router.post('/schedule', async (req, res) => {
    const input = parseOrThrow(createScheduleSchema, req.body);
    const row = await createSchedule(currentUser(req).id, input);
    res.status(201).json({ schedule: toScheduleDto(row) });
  });

  router.get('/schedule/:id', async (req, res) => {
    const row = await getSchedule(currentUser(req).id, requireUuid(req.params.id, SCHEDULE_NOT_FOUND));
    res.json({ schedule: toScheduleDto(row) });
  });

  router.patch('/schedule/:id', async (req, res) => {
    const id = requireUuid(req.params.id, SCHEDULE_NOT_FOUND);
    const input = parseOrThrow(updateScheduleSchema, req.body);
    const row = await updateSchedule(currentUser(req).id, id, input);
    res.json({ schedule: toScheduleDto(row) });
  });

  router.delete('/schedule/:id', async (req, res) => {
    await deleteSchedule(currentUser(req).id, requireUuid(req.params.id, SCHEDULE_NOT_FOUND));
    res.status(204).end();
  });

  return router;
}
