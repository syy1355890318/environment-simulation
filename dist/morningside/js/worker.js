// Evaluates designs off the page's thread so the views keep moving.
import {loadBase} from './data.js';
import {evaluate} from './design.js';

let base = null;
self.onmessage = async ({data}) => {
  if (!base) base = await loadBase(new URL('../data/morningside.json', import.meta.url));
  const {id, design, when, options} = data;
  try {
    self.postMessage({id, result: evaluate(base, design, when, options)});
  } catch (error) {
    self.postMessage({id, error: error.message});
  }
};
