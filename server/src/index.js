import { createReview } from './review.js';
import { handle, tidy } from './library.js';

export default {
  fetch: (req, env) => handle(req, env, createReview(env)),
  scheduled: (_event, env) => tidy(env, createReview(env)),
};
