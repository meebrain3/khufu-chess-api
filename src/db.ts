import { neon } from '@neondatabase/serverless';
import { GoogleIdentity, schemaForSub } from './auth';

export type Sql = ReturnType<typeof neon>;

export function db(connectionString: string): Sql {
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  return neon(connectionString);
}

export interface PlayerRecord {
  playerId: string;
  schemaName: string;
  name: string | null;
  email: string | null;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
}

/**
 * First sign-in creates the player's own Neon schema: profile, rating and
 * match history all live inside it.
 */
export async function ensurePlayerSchema(sql: Sql, identity: GoogleIdentity): Promise<PlayerRecord> {
  const schema = schemaForSub(identity.sub);

  await sql.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  await sql.query(`
    CREATE TABLE IF NOT EXISTS ${schema}.profile (
      player_id text PRIMARY KEY,
      google_sub text UNIQUE NOT NULL,
      email text,
      name text,
      picture text,
      rating integer NOT NULL DEFAULT 1200,
      wins integer NOT NULL DEFAULT 0,
      losses integer NOT NULL DEFAULT 0,
      draws integer NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      last_seen timestamptz NOT NULL DEFAULT now()
    )`);
  await sql.query(`
    CREATE TABLE IF NOT EXISTS ${schema}.matches (
      match_id text PRIMARY KEY,
      room_code text NOT NULL,
      color text NOT NULL,
      opponent_name text,
      opponent_sub text,
      result text,
      result_reason text,
      moves_san text[] NOT NULL DEFAULT '{}',
      final_fen text,
      played_at timestamptz NOT NULL DEFAULT now()
    )`);

  const playerId = `kh_${identity.sub}`;
  const rows = (await sql.query(
    `INSERT INTO ${schema}.profile (player_id, google_sub, email, name, picture)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (google_sub) DO UPDATE SET
       last_seen = now(),
       email = COALESCE(EXCLUDED.email, ${schema}.profile.email),
       name = COALESCE(EXCLUDED.name, ${schema}.profile.name),
       picture = COALESCE(EXCLUDED.picture, ${schema}.profile.picture)
     RETURNING player_id, name, email, rating, wins, losses, draws`,
    [playerId, identity.sub, identity.email ?? null, identity.name ?? null, identity.picture ?? null],
  )) as any[];

  const row = rows[0] as any;
  return {
    playerId: row.player_id,
    schemaName: schema,
    name: row.name,
    email: row.email,
    rating: row.rating,
    wins: row.wins,
    losses: row.losses,
    draws: row.draws,
  };
}

export async function ensureRoomTable(sql: Sql): Promise<void> {
  await sql.query(`CREATE TABLE IF NOT EXISTS public.khufu_rooms (
      code text PRIMARY KEY,
      match_id text NOT NULL,
      white_sub text NOT NULL,
      white_name text,
      black_sub text,
      black_name text,
      status text NOT NULL DEFAULT 'waiting',
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
}

export async function registerRoom(
  sql: Sql,
  room: { code: string; matchId: string; whiteSub: string; whiteName: string | null },
): Promise<void> {
  await ensureRoomTable(sql);
  await sql.query(
    `INSERT INTO public.khufu_rooms (code, match_id, white_sub, white_name)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (code) DO NOTHING`,
    [room.code, room.matchId, room.whiteSub, room.whiteName],
  );
}

export async function findRoom(sql: Sql, code: string): Promise<any | null> {
  try {
    const rows = (await sql.query(`SELECT * FROM public.khufu_rooms WHERE code = $1 LIMIT 1`, [code])) as any[];
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

export async function attachOpponent(
  sql: Sql,
  code: string,
  blackSub: string,
  blackName: string | null,
): Promise<void> {
  await sql.query(
    `UPDATE public.khufu_rooms SET black_sub = $2, black_name = $3, status = 'playing' WHERE code = $1`,
    [code, blackSub, blackName],
  );
}

export async function saveMatchResult(
  sql: Sql,
  input: {
    sub: string;
    matchId: string;
    roomCode: string;
    color: 'w' | 'b';
    opponentName: string | null;
    opponentSub: string | null;
    result: 'win' | 'loss' | 'draw';
    reason: string;
    movesSan: string[];
    finalFen: string;
  },
): Promise<void> {
  const schema = schemaForSub(input.sub);
  await sql.query(
    `INSERT INTO ${schema}.matches (match_id, room_code, color, opponent_name, opponent_sub, result, result_reason, moves_san, final_fen)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (match_id) DO NOTHING`,
    [
      input.matchId,
      input.roomCode,
      input.color,
      input.opponentName,
      input.opponentSub,
      input.result,
      input.reason,
      input.movesSan,
      input.finalFen,
    ],
  );
  const column = input.result === 'win' ? 'wins' : input.result === 'loss' ? 'losses' : 'draws';
  await sql.query(
    `UPDATE ${schema}.profile SET ${column} = ${column} + 1, last_seen = now() WHERE google_sub = $1`,
    [input.sub],
  );
}

export async function playerHistory(sql: Sql, sub: string, limit = 20): Promise<any[]> {
  const schema = schemaForSub(sub);
  const rows = (await sql.query(
    `SELECT match_id, room_code, color, opponent_name, result, result_reason, played_at
     FROM ${schema}.matches ORDER BY played_at DESC LIMIT $1`,
    [limit],
  )) as any[];
  return rows;
}
