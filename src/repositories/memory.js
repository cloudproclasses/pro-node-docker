import { randomUUID } from 'node:crypto';

// In-memory store for local development and tests. Not for multi-instance production use.
export function createMemoryRepository() {
  const tasks = new Map();

  return {
    kind: 'memory',

    async list({ limit, offset, completed }) {
      const all = [...tasks.values()]
        .reverse()
        .filter((t) => completed === undefined || t.completed === completed);
      return { items: all.slice(offset, offset + limit).map((t) => ({ ...t })), total: all.length };
    },

    async get(id) {
      const task = tasks.get(id);
      return task ? { ...task } : null;
    },

    async create({ title, description = null, completed = false }) {
      const now = new Date().toISOString();
      const task = { id: randomUUID(), title, description, completed, createdAt: now, updatedAt: now };
      tasks.set(task.id, task);
      return { ...task };
    },

    async update(id, patch) {
      const task = tasks.get(id);
      if (!task) return null;
      Object.assign(task, patch, { updatedAt: new Date().toISOString() });
      return { ...task };
    },

    async remove(id) {
      return tasks.delete(id);
    },

    async ping() {},

    async close() {},
  };
}
