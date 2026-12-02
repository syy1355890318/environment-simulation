// Evaluates and records designs off the page's thread so the views keep moving.
import {loadBase} from './data.js';
import {evaluate, trace} from './design.js';

let base = null;
self.onmessage = async ({data}) => {
  if (!base) base = await loadBase(new URL('../data/morningside.json', import.meta.url));
  const {id, kind, design, when, options} = data;
  try {
    if (kind === 'trace') {
      const result = trace(base, design, when, options);
      self.postMessage({id, result}, [result.visits.buffer]);
    } else self.postMessage({id, result: evaluate(base, design, when, options)});
  } catch (error) {
    self.postMessage({id, error: error.message});
  }
};
