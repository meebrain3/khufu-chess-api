import { findLegalMove, parseFEN, toFEN } from './chess/board';
import { GameState, applyMove, gameStatus, newGame, toSAN } from './chess/engine';
import { Color, Move, PieceType, START_FEN } from './chess/types';

export interface PlayerSlot {
  sub: string;
  name: string | null;
}

export interface StoredMove {
  from: number;
  to: number;
  promotion?: PieceType;
  san: string;
}

export type RoomStatus = 'waiting' | 'playing' | 'finished';

export interface RoomState {
  code: string;
  matchId: string;
  white: PlayerSlot | null;
  black: PlayerSlot | null;
  moves: StoredMove[];
  status: RoomStatus;
  result: { winner: Color | null; reason: string } | null;
  drawOfferBy: Color | null;
  createdAt: string;
}

export function createRoom(code: string, matchId: string, white: PlayerSlot): RoomState {
  return {
    code,
    matchId,
    white,
    black: null,
    moves: [],
    status: 'waiting',
    result: null,
    drawOfferBy: null,
    createdAt: new Date().toISOString(),
  };
}

/** Rebuild the full game (including repetition history) from the stored moves. */
export function replay(room: RoomState): GameState {
  let state = newGame(START_FEN);
  for (const stored of room.moves) {
    const move = findLegalMove(state.position, stored.from, stored.to, stored.promotion);
    if (!move) break;
    state = applyMove(state, move);
  }
  return state;
}

export function sideOf(room: RoomState, sub: string): Color | null {
  if (room.white?.sub === sub) return 'w';
  if (room.black?.sub === sub) return 'b';
  return null;
}

export function publicView(room: RoomState) {
  const state = replay(room);
  const last = room.moves[room.moves.length - 1] ?? null;
  return {
    code: room.code,
    matchId: room.matchId,
    fen: toFEN(state.position),
    turn: state.position.turn,
    movesSan: room.moves.map((m) => m.san),
    // إحداثيات النقلات — محتاجة عشان الطرف التاني يفك الرسالة من نقلات الغرفة.
    moves: room.moves.map((m) => ({ from: m.from, to: m.to, promotion: m.promotion ?? null })),
    white: room.white,
    black: room.black,
    status: room.status,
    result: room.result,
    drawOfferBy: room.drawOfferBy,
    lastMove: last ? { from: last.from, to: last.to } : null,
  };
}

export interface MoveOutcome {
  ok: boolean;
  error?: string;
  room: RoomState;
  finished?: boolean;
}

export function joinRoom(room: RoomState, player: PlayerSlot): MoveOutcome {
  if (room.status === 'finished') return { ok: false, error: 'المباراة خلصت', room };
  if (room.white?.sub === player.sub || room.black?.sub === player.sub) {
    return { ok: true, room };
  }
  if (!room.white) {
    return { ok: true, room: { ...room, white: player } };
  }
  if (!room.black) {
    return { ok: true, room: { ...room, black: player, status: 'playing' } };
  }
  return { ok: false, error: 'الغرفة مليانة', room };
}

export function applyClientMove(
  room: RoomState,
  sub: string,
  input: { from: number; to: number; promotion?: PieceType },
): MoveOutcome {
  const color = sideOf(room, sub);
  if (!color) return { ok: false, error: 'مش لاعب في المباراة دي', room };
  if (room.status === 'finished') return { ok: false, error: 'المباراة خلصت', room };
  // الغرفة المستنية: الأبيض (اللي فتحها) يبدأ يلعب وهو مستني، والأسود يستنى.
  if (!room.white) return { ok: false, error: 'مستنيين الخصم', room };
  if (!room.black && color === 'b') return { ok: false, error: 'مستنيين الخصم', room };

  const state = replay(room);
  if (state.position.turn !== color) return { ok: false, error: 'مش دورك', room };

  const move: Move | null = findLegalMove(state.position, input.from, input.to, input.promotion);
  if (!move) return { ok: false, error: 'نقلة غير قانونية', room };

  const san = toSAN(state, move);
  const next = applyMove(state, move);
  const status = gameStatus(next);
  const stored: StoredMove = { from: move.from, to: move.to, promotion: move.promotion, san };

  const updated: RoomState = {
    ...room,
    moves: [...room.moves, stored],
    drawOfferBy: null,
  };

  if (status === 'checkmate') {
    updated.status = 'finished';
    updated.result = { winner: color, reason: 'كش مات' };
    return { ok: true, room: updated, finished: true };
  }
  if (status === 'stalemate') {
    updated.status = 'finished';
    updated.result = { winner: null, reason: 'تعادل — مفيش نقلات' };
    return { ok: true, room: updated, finished: true };
  }
  if (status === 'draw-50') {
    updated.status = 'finished';
    updated.result = { winner: null, reason: 'تعادل — ٥٠ نقلة' };
    return { ok: true, room: updated, finished: true };
  }
  if (status === 'draw-material') {
    updated.status = 'finished';
    updated.result = { winner: null, reason: 'تعادل — قطع مش كفاية' };
    return { ok: true, room: updated, finished: true };
  }
  if (status === 'draw-repetition') {
    updated.status = 'finished';
    updated.result = { winner: null, reason: 'تعادل — تكرار الوضع' };
    return { ok: true, room: updated, finished: true };
  }
  return { ok: true, room: updated };
}

export function resign(room: RoomState, sub: string): MoveOutcome {
  const color = sideOf(room, sub);
  if (!color) return { ok: false, error: 'مش لاعب في المباراة دي', room };
  if (room.status === 'finished') return { ok: false, error: 'المباراة خلصت', room };
  return {
    ok: true,
    finished: true,
    room: {
      ...room,
      status: 'finished',
      result: { winner: color === 'w' ? 'b' : 'w', reason: 'استسلام' },
    },
  };
}

export function offerDraw(room: RoomState, sub: string): MoveOutcome {
  const color = sideOf(room, sub);
  if (!color) return { ok: false, error: 'مش لاعب في المباراة دي', room };
  if (room.status !== 'playing') return { ok: false, error: 'المباراة مش شغالة', room };
  return { ok: true, room: { ...room, drawOfferBy: color } };
}

export function respondToDraw(room: RoomState, sub: string, accept: boolean): MoveOutcome {
  const color = sideOf(room, sub);
  if (!color) return { ok: false, error: 'مش لاعب في المباراة دي', room };
  if (!room.drawOfferBy || room.drawOfferBy === color) {
    return { ok: false, error: 'مفيش عرض تعادل', room };
  }
  if (!accept) return { ok: true, room: { ...room, drawOfferBy: null } };
  return {
    ok: true,
    finished: true,
    room: {
      ...room,
      status: 'finished',
      drawOfferBy: null,
      result: { winner: null, reason: 'تعادل بالاتفاق' },
    },
  };
}

/** جولة جديدة في نفس الغرفة: تصفير الرقعة والنقلات والنتيجة. */
export function resetRoom(room: RoomState, sub: string): MoveOutcome {
  const color = sideOf(room, sub);
  if (!color) return { ok: false, error: 'مش لاعب في المباراة دي', room };
  if (room.status !== 'finished') return { ok: false, error: 'المباراة لسه شغالة', room };
  return {
    ok: true,
    room: {
      ...room,
      moves: [],
      status: room.black ? 'playing' : 'waiting',
      result: null,
      drawOfferBy: null,
    },
  };
}

export function roomFromJson(json: unknown): RoomState | null {
  if (!json || typeof json !== 'object') return null;
  const value = json as RoomState;
  return value.code ? value : null;
}

export { parseFEN };
