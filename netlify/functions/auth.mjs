import { handle } from '../lib/app.mjs';
export default handle;
export const config = {
  path: ['/api/login', '/api/register'],
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};
