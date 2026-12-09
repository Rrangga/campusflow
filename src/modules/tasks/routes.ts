import { Router } from 'express';
import { requireUuid } from '../../lib/ids.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import { createTaskSchema, listTasksQuery, updateTaskSchema } from './schemas.js';
import {
  createTask,
  cycleStatus,
  deleteTask,
  getTask,
  listTasks,
  taskSummary,
  TASK_NOT_FOUND,
  toTaskDtoAsync,
  toTaskDtos,
  updateTask,
} from './service.js';

export function tasksRouter(): Router {
  const router = Router();
  router.use('/tasks', requireAuth);

  router.get('/tasks', async (req, res) => {
    const user = currentUser(req);
    const query = parseOrThrow(listTasksQuery, req.query);
    const rows = await listTasks(user.id, query, user.timezone);
    res.json({ tasks: await toTaskDtos(rows) });
  });

  router.get('/tasks/summary', async (req, res) => {
    res.json(await taskSummary(currentUser(req).id));
  });

  router.post('/tasks', async (req, res) => {
    const input = parseOrThrow(createTaskSchema, req.body);
    const task = await createTask(currentUser(req).id, input);
    res.status(201).json({ task: await toTaskDtoAsync(task) });
  });

  router.get('/tasks/:id', async (req, res) => {
    const task = await getTask(currentUser(req).id, requireUuid(req.params.id, TASK_NOT_FOUND));
    res.json({ task: await toTaskDtoAsync(task) });
  });

  router.patch('/tasks/:id', async (req, res) => {
    const id = requireUuid(req.params.id, TASK_NOT_FOUND);
    const input = parseOrThrow(updateTaskSchema, req.body);
    const task = await updateTask(currentUser(req).id, id, input);
    res.json({ task: await toTaskDtoAsync(task) });
  });

  router.post('/tasks/:id/cycle-status', async (req, res) => {
    const task = await cycleStatus(currentUser(req).id, requireUuid(req.params.id, TASK_NOT_FOUND));
    res.json({ task: await toTaskDtoAsync(task) });
  });

  router.delete('/tasks/:id', async (req, res) => {
    await deleteTask(currentUser(req).id, requireUuid(req.params.id, TASK_NOT_FOUND));
    res.status(204).end();
  });

  return router;
}
