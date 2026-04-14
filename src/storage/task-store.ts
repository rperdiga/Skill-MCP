import { mkdir, open, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { resolveProjectTaskDir, isWithinBase } from '../util/path-helpers.js';
import { PROJECTS_DIR } from '../config.js';

export interface Task {
  id: string;
  subject: string;
  description: string;
  status: 'pending' | 'in_progress' | 'completed' | 'deleted';
  blockedBy: string[];
  metadata: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface TaskUpdate {
  status?: Task['status'];
  description?: string;
  metadata?: Record<string, any>;
  blockedBy?: string[];
}

export class InvalidTaskFileError extends Error {
  constructor(public readonly taskPath: string, message: string) {
    super(message);
    this.name = 'InvalidTaskFileError';
  }
}

const projectLocks = new Map<string, Promise<unknown>>();
const TASK_STORE_LOCK_FILE = '.task-store.lock';
const TASK_SEQUENCE_FILE = '.task-seq';
const LOCK_WAIT_TIMEOUT_MS = 5_000;
const LOCK_RETRY_DELAY_MS = 50;
const LOCK_STALE_AFTER_MS = 30_000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function validatePath(dir: string): void {
  if (!isWithinBase(dir, PROJECTS_DIR)) {
    throw new Error('Path traversal detected');
  }
}

function parseNumericId(value: string): number | null {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function normalizeTask(taskPath: string, raw: unknown): Task {
  if (!raw || typeof raw !== 'object') {
    throw new InvalidTaskFileError(taskPath, 'Task file does not contain an object payload');
  }

  const task = raw as Partial<Task>;
  const validStatuses: Task['status'][] = ['pending', 'in_progress', 'completed', 'deleted'];

  if (typeof task.id !== 'string' || task.id.length === 0) {
    throw new InvalidTaskFileError(taskPath, 'Task is missing a valid id');
  }
  if (typeof task.subject !== 'string' || task.subject.length === 0) {
    throw new InvalidTaskFileError(taskPath, 'Task is missing a valid subject');
  }
  if (typeof task.description !== 'string') {
    throw new InvalidTaskFileError(taskPath, 'Task is missing a valid description');
  }
  if (!task.status || !validStatuses.includes(task.status)) {
    throw new InvalidTaskFileError(taskPath, 'Task has an invalid status');
  }
  if (!Array.isArray(task.blockedBy) || task.blockedBy.some((entry) => typeof entry !== 'string')) {
    throw new InvalidTaskFileError(taskPath, 'Task blockedBy must be an array of strings');
  }
  if (typeof task.createdAt !== 'string' || typeof task.updatedAt !== 'string') {
    throw new InvalidTaskFileError(taskPath, 'Task timestamps are missing or invalid');
  }
  if (task.metadata !== undefined && (!task.metadata || typeof task.metadata !== 'object' || Array.isArray(task.metadata))) {
    throw new InvalidTaskFileError(taskPath, 'Task metadata must be an object');
  }

  return {
    id: task.id,
    subject: task.subject,
    description: task.description,
    status: task.status,
    blockedBy: task.blockedBy,
    metadata: task.metadata ?? {},
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

async function readTaskFile(filePath: string): Promise<Task> {
  const raw = await readFile(filePath, 'utf-8');

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new InvalidTaskFileError(filePath, 'Task file contains invalid JSON');
  }

  return normalizeTask(filePath, parsed);
}

async function writeTaskFile(dir: string, id: string, task: Task): Promise<void> {
  const filePath = join(dir, `${id}.json`);
  const tmpPath = join(dir, `.${id}.json.tmp.${randomUUID()}`);
  await writeFile(tmpPath, JSON.stringify(task, null, 2), 'utf-8');
  await rename(tmpPath, filePath);
}

async function readHighWaterMark(dir: string): Promise<number> {
  const sequencePath = join(dir, TASK_SEQUENCE_FILE);

  try {
    const raw = await readFile(sequencePath, 'utf-8');
    const parsed = Number.parseInt(raw.trim(), 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch (error: any) {
    if (error.code === 'ENOENT') return 0;
    throw error;
  }
}

async function writeHighWaterMark(dir: string, nextValue: number): Promise<void> {
  const sequencePath = join(dir, TASK_SEQUENCE_FILE);
  const tmpPath = join(dir, `.${TASK_SEQUENCE_FILE}.tmp.${randomUUID()}`);
  await writeFile(tmpPath, `${nextValue}\n`, 'utf-8');
  await rename(tmpPath, sequencePath);
}

async function nextTaskId(dir: string): Promise<string> {
  const highWaterMark = await readHighWaterMark(dir);

  let files: string[];
  try {
    files = await readdir(dir);
  } catch (error: any) {
    if (error.code === 'ENOENT') return String(highWaterMark + 1);
    throw error;
  }

  let maxId = highWaterMark;

  for (const file of files) {
    if (!file.endsWith('.json')) continue;

    const fileId = parseNumericId(file.replace(/\.json$/i, ''));
    if (fileId !== null) {
      maxId = Math.max(maxId, fileId);
    }

    try {
      const task = await readTaskFile(join(dir, file));
      const taskId = parseNumericId(task.id);
      if (taskId !== null) {
        maxId = Math.max(maxId, taskId);
      }
    } catch (error) {
      if (!(error instanceof InvalidTaskFileError)) {
        throw error;
      }
    }
  }

  return String(maxId + 1);
}

async function acquireFileLock(lockPath: string): Promise<() => Promise<void>> {
  const deadline = Date.now() + LOCK_WAIT_TIMEOUT_MS;

  while (true) {
    try {
      const handle = await open(lockPath, 'wx');
      try {
        await handle.writeFile(`${process.pid}\n`, 'utf-8');
      } finally {
        await handle.close();
      }

      return async () => {
        try {
          await unlink(lockPath);
        } catch (error: any) {
          if (error.code !== 'ENOENT') {
            throw error;
          }
        }
      };
    } catch (error: any) {
      if (error.code !== 'EEXIST') {
        throw error;
      }

      try {
        const lockStats = await stat(lockPath);
        if (Date.now() - lockStats.mtimeMs > LOCK_STALE_AFTER_MS) {
          await unlink(lockPath);
          continue;
        }
      } catch (lockError: any) {
        if (lockError.code === 'ENOENT') {
          continue;
        }
        throw lockError;
      }

      if (Date.now() >= deadline) {
        throw new Error('Timed out waiting for the task store lock');
      }

      await delay(LOCK_RETRY_DELAY_MS);
    }
  }
}

async function withTaskProjectLock<T>(project: string, dir: string, fn: () => Promise<T>): Promise<T> {
  const existing = projectLocks.get(project) || Promise.resolve();
  const run = async () => {
    validatePath(dir);
    await mkdir(dir, { recursive: true });
    const release = await acquireFileLock(join(dir, TASK_STORE_LOCK_FILE));
    try {
      return await fn();
    } finally {
      await release();
    }
  };
  const next = existing.then(run, run);
  projectLocks.set(project, next);

  try {
    return await next;
  } finally {
    if (projectLocks.get(project) === next) {
      projectLocks.delete(project);
    }
  }
}

export async function createTask(
  project: string,
  subject: string,
  description: string,
  status: Task['status'] = 'pending',
  blockedBy: string[] = []
): Promise<Task> {
  const dir = resolveProjectTaskDir(project);
  return withTaskProjectLock(project, dir, async () => {
    const id = await nextTaskId(dir);
    const now = new Date().toISOString();

    const task: Task = {
      id,
      subject,
      description,
      status,
      blockedBy,
      metadata: {},
      createdAt: now,
      updatedAt: now,
    };

    await writeTaskFile(dir, id, task);
    const numericId = parseNumericId(id);
    if (numericId !== null) {
      await writeHighWaterMark(dir, numericId);
    }

    return task;
  });
}

export async function getTask(project: string, id: string): Promise<Task | null> {
  const dir = resolveProjectTaskDir(project);
  validatePath(dir);
  const filePath = join(dir, `${id}.json`);

  try {
    return await readTaskFile(filePath);
  } catch (e: any) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

export async function listTasks(project: string, statusFilter?: string): Promise<Task[]> {
  const dir = resolveProjectTaskDir(project);
  validatePath(dir);
  const tasks: Task[] = [];

  let files: string[];
  try {
    files = await readdir(dir);
  } catch (e: any) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }

  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    try {
      const task = await readTaskFile(join(dir, file));
      if (task.status === 'deleted') continue;
      if (statusFilter && task.status !== statusFilter) continue;
      tasks.push(task);
    } catch {
      // Skip invalid files
    }
  }

  return tasks.sort((a, b) => parseInt(a.id) - parseInt(b.id));
}

export async function updateTask(
  project: string,
  id: string,
  updates: TaskUpdate
): Promise<Task | null> {
  const dir = resolveProjectTaskDir(project);
  return withTaskProjectLock(project, dir, async () => {
    const filePath = join(dir, `${id}.json`);

    let task: Task;
    try {
      task = await readTaskFile(filePath);
    } catch (error: any) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }

    if (updates.status !== undefined) task.status = updates.status;
    if (updates.description !== undefined) task.description = updates.description;
    if (updates.blockedBy !== undefined) task.blockedBy = updates.blockedBy;
    if (updates.metadata !== undefined) {
      task.metadata = { ...task.metadata, ...updates.metadata };
    }
    task.updatedAt = new Date().toISOString();

    await writeTaskFile(dir, id, task);
    return task;
  });
}

export async function deleteTask(project: string, id: string): Promise<Task | null> {
  return updateTask(project, id, { status: 'deleted' });
}
