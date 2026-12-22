// Tap-to-play for everyone: GET /api/links?type=movie&id=155&region=us  ->  { links: { netflix: "https://www.netflix.com/title/..." } }
// The app asks this when the phone has no Movie of the Night key of its own. It uses the site's key (STREAMING_KEY in Netlify)
// and the same lookup as the share page. Only a service's own address comes back. Cached at the edge for a day, so a title
// that a hundred phones open costs one lookup. Off without the key, in an uncovered country, or when the plan runs out: { links: {} }.
import { COUNTRIES } from '../../public/lib/leaving.js';
import { fetchLinks } from './title.mjs';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': '*' };
const send = (body, status = 200, cache = 'no-store') => new Response(JSON.stringify(body), {
  status,
  headers: { ...CORS, 'content-type': 'application/json; charset=utf-8', 'cache-control': cache, ...(cache === 'no-store' ? {} : { 'netlify-cdn-cache-control': cache }) },
});

export default async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'GET') return send({ error: 'GET only' }, 405);
  const u = new URL(req.url);
  const type = u.searchParams.get('type');
  const id = u.searchParams.get('id') ?? '';
  const region = (u.searchParams.get('region') ?? '').toLowerCase();
  if (!['movie', 'tv'].includes(type) || !/^\d{1,9}$/.test(id) || !COUNTRIES.has(region)) return send({ links: {} }, 400);
  const key = process.env.STREAMING_KEY;
  if (!key) return send({ links: {} }, 200, 'public, max-age=300, s-maxage=600');
  const links = await fetchLinks(key, type, id, region);
  return send({ links }, 200, Object.keys(links).length ? 'public, max-age=3600, s-maxage=86400' : 'public, max-age=300, s-maxage=1800');
};

export const config = { path: '/api/links' };
