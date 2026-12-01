// A few workers sharing a queue of design evaluations and recorded runs.
export function createPool(size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))) {
  const workers = [], queue = [], waiting = new Map();
  let serial = 0;
  for (let n = 0; n < size; n++) {
    const worker = new Worker(new URL('./worker.js', import.meta.url), {type: 'module'});
    worker.busy = false;
    worker.onmessage = ({data}) => {
      const job = waiting.get(data.id);
      waiting.delete(data.id);
      worker.busy = false;
      data.error ? job.reject(new Error(data.error)) : job.resolve(data.result);
      next();
    };
    workers.push(worker);
  }
  function next() {
    const idle = workers.find(worker => !worker.busy);
    if (!idle || !queue.length) return;
    const job = queue.shift();
    idle.busy = true;
    waiting.set(job.id, job);
    idle.postMessage({id: job.id, kind: job.kind, design: job.design, when: job.when, options: job.options});
  }
  return {
    size,
    evaluate(design, when, options) {
      return new Promise((resolve, reject) => { queue.push({id: ++serial, kind: 'evaluate', design, when, options, resolve, reject}); next(); });
    },
    // One recorded run: visits per cell, each agent's trail, and its measurements.
    trace(design, when, options) {
      return new Promise((resolve, reject) => { queue.push({id: ++serial, kind: 'trace', design, when, options, resolve, reject}); next(); });
    },
    // Drop work not yet started.
    clear() { for (const job of queue.splice(0)) job.reject(new Error('cancelled')); }
  };
}
