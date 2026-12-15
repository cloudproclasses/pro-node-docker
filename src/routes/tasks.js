import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../errors.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const taskFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable(),
  completed: z.boolean(),
};

const createSchema = z.strictObject({
  title: taskFields.title,
  description: taskFields.description.optional(),
  completed: taskFields.completed.optional(),
});

const updateSchema = z
  .strictObject({
    title: taskFields.title.optional(),
    description: taskFields.description.optional(),
    completed: taskFields.completed.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'At least one field is required' });

const listSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  completed: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

function parse(schema, input) {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw new HttpError(400, 'Validation failed', details);
  }
  return result.data;
}

function taskId(req) {
  const { id } = req.params;
  if (!UUID_RE.test(id)) throw new HttpError(404, 'Task not found');
  return id;
}

export function tasksRouter(repository) {
  const router = Router();

  router.get('/', async (req, res) => {
    const query = parse(listSchema, req.query);
    const { items, total } = await repository.list(query);
    res.json({ data: items, meta: { total, limit: query.limit, offset: query.offset } });
  });

  router.post('/', async (req, res) => {
    const task = await repository.create(parse(createSchema, req.body));
    res.status(201).location(`${req.baseUrl}/${task.id}`).json({ data: task });
  });

  router.get('/:id', async (req, res) => {
    const task = await repository.get(taskId(req));
    if (!task) throw new HttpError(404, 'Task not found');
    res.json({ data: task });
  });

  router.patch('/:id', async (req, res) => {
    const id = taskId(req);
    const task = await repository.update(id, parse(updateSchema, req.body));
    if (!task) throw new HttpError(404, 'Task not found');
    res.json({ data: task });
  });

  router.delete('/:id', async (req, res) => {
    const removed = await repository.remove(taskId(req));
    if (!removed) throw new HttpError(404, 'Task not found');
    res.status(204).end();
  });

  return router;
}
