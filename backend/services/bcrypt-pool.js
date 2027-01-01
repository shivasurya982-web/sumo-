const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort } = require('worker_threads');
const bcrypt = require('bcryptjs');

if (!isMainThread && parentPort) {
  parentPort.on('message', async (task) => {
    const { id, op, value, saltOrHash } = task;
    try {
      let result;
      if (op === 'compare') {
        result = await bcrypt.compare(String(value || ''), String(saltOrHash || ''));
      } else if (op === 'hash') {
        result = await bcrypt.hash(String(value || ''), Number(saltOrHash) || 10);
      } else {
        throw new Error('Unknown bcrypt op');
      }
      parentPort.postMessage({ id, ok: true, result });
    } catch (err) {
      parentPort.postMessage({ id, ok: false, error: err && err.message ? err.message : 'Hash worker error' });
    }
  });
}

// Bounded pool (2..4 workers) keeps memory predictable (<80MB) while avoiding main-thread blocking.
const POOL_SIZE = Math.min(Math.max((os.cpus && os.cpus().length) || 2, 2), 4);
const workers = [];
const queue = [];
const inFlight = new Map();
let nextTaskId = 1;
let initialized = false;

function spawnWorker(slotIdx) {
  const w = new Worker(__filename);
  w._busy = false;
  w._slotIdx = slotIdx;
  if (typeof w.unref === 'function') w.unref();

  w.on('message', (msg) => {
    w._busy = false;
    const pending = inFlight.get(msg.id);
    if (pending) {
      inFlight.delete(msg.id);
      if (msg.ok) pending.resolve(msg.result);
      else pending.reject(new Error(msg.error || 'bcrypt worker error'));
    }
    pumpQueue();
  });

  w.on('error', (err) => {
    w._busy = false;
    for (const [id, pending] of inFlight) {
      if (pending.worker === w) {
        inFlight.delete(id);
        pending.reject(err);
      }
    }
    workers[slotIdx] = null;
    pumpQueue();
  });

  w.on('exit', () => {
    for (const [id, pending] of inFlight) {
      if (pending.worker === w) {
        inFlight.delete(id);
        pending.reject(new Error('bcrypt worker exited unexpectedly'));
      }
    }
    if (workers[slotIdx] === w) workers[slotIdx] = null;
    pumpQueue();
  });

  workers[slotIdx] = w;
  return w;
}

function ensurePool() {
  if (initialized) return;
  initialized = true;
  for (let i = 0; i < POOL_SIZE; i++) {
    spawnWorker(i);
  }
}

function pumpQueue() {
  if (queue.length === 0) return;
  for (let i = 0; i < POOL_SIZE && queue.length > 0; i++) {
    let w = workers[i];
    if (!w) w = spawnWorker(i);
    if (w && !w._busy) {
      const task = queue.shift();
      w._busy = true;
      inFlight.set(task.id, { resolve: task.resolve, reject: task.reject, worker: w });
      w.postMessage({ id: task.id, op: task.op, value: task.value, saltOrHash: task.saltOrHash });
    }
  }
}

function runWorkerTask(op, value, saltOrHash) {
  if (!isMainThread) {
    return op === 'compare'
      ? bcrypt.compare(String(value || ''), String(saltOrHash || ''))
      : bcrypt.hash(String(value || ''), Number(saltOrHash) || 10);
  }
  ensurePool();
  return new Promise((resolve, reject) => {
    const id = nextTaskId++;
    queue.push({ id, op, value, saltOrHash, resolve, reject });
    pumpQueue();
  });
}

function compareAsync(password, hash) {
  if (!password || !hash || typeof hash !== 'string') return Promise.resolve(false);
  return runWorkerTask('compare', String(password), String(hash));
}

function hashAsync(password, rounds = 10) {
  return runWorkerTask('hash', String(password || ''), rounds);
}

module.exports = {
  compareAsync,
  hashAsync
};
