import { Router } from 'express';
import { requireUuid } from '../../lib/ids.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import {
  AGENDA_NOT_FOUND,
  createAgenda,
  createAgendaSchema,
  deleteAgenda,
  getAgenda,
  listAgendaQuery,
  listAgendas,
  toAgendaDto,
  updateAgenda,
  updateAgendaSchema,
} from './service.js';

export function agendaRouter(): Router {
  const router = Router();
  router.use('/agendas', requireAuth);

  router.get('/agendas', async (req, res) => {
    const { from, to } = parseOrThrow(listAgendaQuery, req.query);
    const rows = await listAgendas(currentUser(req).id, from, to);
    res.json({ agendas: rows.map(toAgendaDto) });
  });

  router.post('/agendas', async (req, res) => {
    const input = parseOrThrow(createAgendaSchema, req.body);
    res.status(201).json({ agenda: toAgendaDto(await createAgenda(currentUser(req).id, input)) });
  });

  router.get('/agendas/:id', async (req, res) => {
    const row = await getAgenda(currentUser(req).id, requireUuid(req.params.id, AGENDA_NOT_FOUND));
    res.json({ agenda: toAgendaDto(row) });
  });

  router.patch('/agendas/:id', async (req, res) => {
    const id = requireUuid(req.params.id, AGENDA_NOT_FOUND);
    const input = parseOrThrow(updateAgendaSchema, req.body);
    res.json({ agenda: toAgendaDto(await updateAgenda(currentUser(req).id, id, input)) });
  });

  router.delete('/agendas/:id', async (req, res) => {
    await deleteAgenda(currentUser(req).id, requireUuid(req.params.id, AGENDA_NOT_FOUND));
    res.status(204).end();
  });

  return router;
}
