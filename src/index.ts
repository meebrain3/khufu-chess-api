import { GoogleIdentity, verifyGoogleToken } from './auth';
import { attachOpponent, db, ensurePlayerSchema, findRoom, playerHistory, registerRoom } from './db';
import { MatchRoom } from './matchRoom';

export { MatchRoom };

interface Env {
  MATCH_ROOM: DurableObjectNamespace;
  DATABASE_URL: string;
  GOOGLE_CLIENT_ID: string;
  ENVIRONMENT: string;
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, authorization',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...CORS },
  });
}

async function identityOf(request: Request, env: Env): Promise<GoogleIdentity> {
  const header = request.headers.get('authorization') ?? '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7) : '';
  if (!token) throw new Error('missing token');
  return verifyGoogleToken(token, env.GOOGLE_CLIENT_ID, env.ENVIRONMENT);
}

function roomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return code;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (url.pathname === '/api/health') {
      return json({ ok: true, service: 'khufu-chess-api', environment: env.ENVIRONMENT });
    }

    try {
      // First Google sign-in: create the player's own Neon schema.
      if (url.pathname === '/api/players/register' && request.method === 'POST') {
        const identity = await identityOf(request, env);
        const sql = db(env.DATABASE_URL);
        const player = await ensurePlayerSchema(sql, identity);
        return json({ playerId: player.playerId, schemaName: player.schemaName, rating: player.rating, name: player.name });
      }

      if (url.pathname === '/api/players/me' && request.method === 'GET') {
        const identity = await identityOf(request, env);
        const sql = db(env.DATABASE_URL);
        const player = await ensurePlayerSchema(sql, identity);
        const history = await playerHistory(sql, identity.sub);
        return json({ player, history });
      }

      // Create a room: the Durable Object for it is initialised right away.
      if (url.pathname === '/api/matches' && request.method === 'POST') {
        const identity = await identityOf(request, env);
        const body = (await request.json().catch(() => ({}))) as { color?: 'w' | 'b' };
        const code = roomCode();
        const matchId = crypto.randomUUID();
        const sql = db(env.DATABASE_URL);
        await ensurePlayerSchema(sql, identity);
        await registerRoom(sql, { code, matchId, whiteSub: identity.sub, whiteName: identity.name ?? null });

        const stub = env.MATCH_ROOM.get(env.MATCH_ROOM.idFromName(code));
        await stub.fetch(`https://room/init`, {
          method: 'POST',
          body: JSON.stringify({ code, matchId, white: { sub: identity.sub, name: identity.name ?? null } }),
        });
        return json({ matchId, roomCode: code, white: identity.name ?? null, black: null, status: 'waiting', color: body.color ?? 'w' });
      }

      const joinMatch = url.pathname.match(/^\/api\/matches\/([A-Z0-9]{4,8})\/join$/);
      if (joinMatch && request.method === 'POST') {
        const identity = await identityOf(request, env);
        const code = joinMatch[1];
        const sql = db(env.DATABASE_URL);
        const room = await findRoom(sql, code);
        if (!room) return json({ error: 'مفيش غرفة بالكود ده' }, 404);
        await ensurePlayerSchema(sql, identity);
        await attachOpponent(sql, code, identity.sub, identity.name ?? null);
        const stub = env.MATCH_ROOM.get(env.MATCH_ROOM.idFromName(code));
        const state = await stub.fetch(`https://room/state`);
        return json({ roomCode: code, matchId: room.match_id, state: await state.json() });
      }

      const stateMatch = url.pathname.match(/^\/api\/matches\/([A-Z0-9]{4,8})$/);
      if (stateMatch && request.method === 'GET') {
        const code = stateMatch[1];
        const stub = env.MATCH_ROOM.get(env.MATCH_ROOM.idFromName(code));
        const state = await stub.fetch(`https://room/state`);
        return json(await state.json());
      }

      // WebSocket entry point for a live room.
      const socketMatch = url.pathname.match(/^\/api\/matches\/([A-Z0-9]{4,8})\/socket$/);
      if (socketMatch) {
        const code = socketMatch[1];
        const token = url.searchParams.get('token') ?? '';
        const identity = await verifyGoogleToken(token, env.GOOGLE_CLIENT_ID, env.ENVIRONMENT);
        const stub = env.MATCH_ROOM.get(env.MATCH_ROOM.idFromName(code));
        const forward = new URL('https://room/socket');
        forward.searchParams.set('sub', identity.sub);
        if (identity.name) forward.searchParams.set('name', identity.name);
        return stub.fetch(forward.toString(), { headers: request.headers });
      }

      return json({ error: 'not found' }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return json({ error: message }, 400);
    }
  },
};
