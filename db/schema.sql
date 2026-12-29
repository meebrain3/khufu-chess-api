-- Khufu Chess — Neon schema reference.
-- The Worker creates one schema per player on first Google sign-in:
--   p_<sanitized google sub>
-- Each schema holds that player's profile, rating and match history.

CREATE SCHEMA IF NOT EXISTS p_example_sub;

CREATE TABLE IF NOT EXISTS p_example_sub.profile (
  player_id   text PRIMARY KEY,
  google_sub  text UNIQUE NOT NULL,
  email       text,
  name        text,
  picture     text,
  rating      integer NOT NULL DEFAULT 1200,
  wins        integer NOT NULL DEFAULT 0,
  losses      integer NOT NULL DEFAULT 0,
  draws       integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_seen   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS p_example_sub.matches (
  match_id       text PRIMARY KEY,
  room_code      text NOT NULL,
  color          text NOT NULL,
  opponent_name  text,
  opponent_sub   text,
  result         text,
  result_reason  text,
  moves_san      text[] NOT NULL DEFAULT '{}',
  final_fen      text,
  played_at      timestamptz NOT NULL DEFAULT now()
);

-- Shared room registry (used to look up a room code before the socket opens).
CREATE TABLE IF NOT EXISTS public.khufu_rooms (
  code        text PRIMARY KEY,
  match_id    text NOT NULL,
  white_sub   text NOT NULL,
  white_name  text,
  black_sub   text,
  black_name  text,
  status      text NOT NULL DEFAULT 'waiting',
  created_at  timestamptz NOT NULL DEFAULT now()
);
