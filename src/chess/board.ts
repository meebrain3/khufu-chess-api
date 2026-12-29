import {
  Board,
  CastlingRights,
  Color,
  Move,
  Piece,
  PieceType,
  Position,
  Square,
  START_FEN,
  opposite,
  squareFromName,
} from './types';

const KNIGHT_DELTAS: [number, number][] = [
  [1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2],
];
const KING_DELTAS: [number, number][] = [
  [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
];
const BISHOP_DIRS: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ROOK_DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const fileOf = (sq: Square) => sq & 7;
const rankOf = (sq: Square) => sq >> 3;
const indexOf = (file: number, rank: number) => rank * 8 + file;
const onBoard = (file: number, rank: number) => file >= 0 && file < 8 && rank >= 0 && rank < 8;

export function emptyBoard(): Board {
  return new Array(64).fill(null);
}

export function pieceAt(pos: Position, sq: Square): Piece | null {
  return pos.board[sq] ?? null;
}

export function clonePosition(pos: Position): Position {
  return {
    board: pos.board.slice(),
    turn: pos.turn,
    castling: { ...pos.castling },
    ep: pos.ep,
    halfmove: pos.halfmove,
    fullmove: pos.fullmove,
  };
}

export function parseFEN(fen: string = START_FEN): Position {
  const [placement, turn, castling, ep, half, full] = fen.trim().split(/\s+/);
  const board = emptyBoard();
  let rank = 7;
  let file = 0;
  for (const ch of placement) {
    if (ch === '/') {
      rank -= 1;
      file = 0;
      continue;
    }
    if (/\d/.test(ch)) {
      file += parseInt(ch, 10);
      continue;
    }
    const color: Color = ch === ch.toUpperCase() ? 'w' : 'b';
    const type = ch.toLowerCase() as PieceType;
    board[indexOf(file, rank)] = { color, type };
    file += 1;
  }
  return {
    board,
    turn: (turn === 'b' ? 'b' : 'w') as Color,
    castling: {
      wk: castling.includes('K'),
      wq: castling.includes('Q'),
      bk: castling.includes('k'),
      bq: castling.includes('q'),
    },
    ep: ep && ep !== '-' ? squareFromName(ep) : null,
    halfmove: half === undefined ? 0 : parseInt(half, 10),
    fullmove: full === undefined ? 1 : parseInt(full, 10),
  };
}

export function toFEN(pos: Position): string {
  let placement = '';
  for (let rank = 7; rank >= 0; rank -= 1) {
    let empty = 0;
    for (let file = 0; file < 8; file += 1) {
      const piece = pos.board[indexOf(file, rank)];
      if (!piece) {
        empty += 1;
        continue;
      }
      if (empty > 0) {
        placement += String(empty);
        empty = 0;
      }
      const letter = piece.type;
      placement += piece.color === 'w' ? letter.toUpperCase() : letter;
    }
    if (empty > 0) placement += String(empty);
    if (rank > 0) placement += '/';
  }
  const castling =
    (pos.castling.wk ? 'K' : '') +
    (pos.castling.wq ? 'Q' : '') +
    (pos.castling.bk ? 'k' : '') +
    (pos.castling.bq ? 'q' : '');
  return [
    placement,
    pos.turn,
    castling || '-',
    pos.ep === null ? '-' : squareNameSafe(pos.ep),
    String(pos.halfmove),
    String(pos.fullmove),
  ].join(' ');
}

function squareNameSafe(sq: Square): string {
  return 'abcdefgh'[fileOf(sq)] + String(rankOf(sq) + 1);
}

export function kingSquare(pos: Position, color: Color): Square {
  for (let sq = 0; sq < 64; sq += 1) {
    const piece = pos.board[sq];
    if (piece && piece.type === 'k' && piece.color === color) return sq;
  }
  return -1;
}

export function isSquareAttacked(pos: Position, sq: Square, by: Color): boolean {
  const file = fileOf(sq);
  const rank = rankOf(sq);
  const board = pos.board;

  // Pawns: a white pawn on (file-1, rank-1) or (file+1, rank-1) attacks sq.
  const pawnRank = by === 'w' ? rank - 1 : rank + 1;
  for (const df of [-1, 1]) {
    const f = file + df;
    if (!onBoard(f, pawnRank)) continue;
    const piece = board[indexOf(f, pawnRank)];
    if (piece && piece.color === by && piece.type === 'p') return true;
  }

  for (const [df, dr] of KNIGHT_DELTAS) {
    const f = file + df;
    const r = rank + dr;
    if (!onBoard(f, r)) continue;
    const piece = board[indexOf(f, r)];
    if (piece && piece.color === by && piece.type === 'n') return true;
  }

  for (const [df, dr] of KING_DELTAS) {
    const f = file + df;
    const r = rank + dr;
    if (!onBoard(f, r)) continue;
    const piece = board[indexOf(f, r)];
    if (piece && piece.color === by && piece.type === 'k') return true;
  }

  const slide = (dirs: [number, number][], types: PieceType[]) => {
    for (const [df, dr] of dirs) {
      let f = file + df;
      let r = rank + dr;
      while (onBoard(f, r)) {
        const piece = board[indexOf(f, r)];
        if (piece) {
          if (piece.color === by && types.includes(piece.type)) return true;
          break;
        }
        f += df;
        r += dr;
      }
    }
    return false;
  };

  if (slide(BISHOP_DIRS, ['b', 'q'])) return true;
  if (slide(ROOK_DIRS, ['r', 'q'])) return true;
  return false;
}

export function inCheck(pos: Position, color: Color): boolean {
  const king = kingSquare(pos, color);
  if (king < 0) return false;
  return isSquareAttacked(pos, king, opposite(color));
}

function addPawnMoves(pos: Position, from: Square, moves: Move[]) {
  const piece = pos.board[from] as Piece;
  const color = piece.color;
  const dir = color === 'w' ? 1 : -1;
  const startRank = color === 'w' ? 1 : 6;
  const promoRank = color === 'w' ? 7 : 0;
  const file = fileOf(from);
  const rank = rankOf(from);

  const pushTargets: Square[] = [];
  const oneRank = rank + dir;
  if (onBoard(file, oneRank) && !pos.board[indexOf(file, oneRank)]) {
    pushTargets.push(indexOf(file, oneRank));
    const twoRank = rank + dir * 2;
    if (rank === startRank && !pos.board[indexOf(file, twoRank)]) {
      pushTargets.push(indexOf(file, twoRank));
    }
  }
  for (const to of pushTargets) {
    if (rankOf(to) === promoRank) {
      for (const promotion of ['q', 'r', 'b', 'n'] as PieceType[]) {
        moves.push({ from, to, piece: 'p', color, promotion });
      }
    } else {
      moves.push({ from, to, piece: 'p', color });
    }
  }

  for (const df of [-1, 1]) {
    const f = file + df;
    const r = rank + dir;
    if (!onBoard(f, r)) continue;
    const to = indexOf(f, r);
    const target = pos.board[to];
    if (target && target.color !== color) {
      if (r === promoRank) {
        for (const promotion of ['q', 'r', 'b', 'n'] as PieceType[]) {
          moves.push({ from, to, piece: 'p', color, captured: target.type, promotion });
        }
      } else {
        moves.push({ from, to, piece: 'p', color, captured: target.type });
      }
    } else if (!target && pos.ep !== null && to === pos.ep) {
      moves.push({ from, to, piece: 'p', color, captured: 'p', enPassant: true });
    }
  }
}

function addStepMoves(pos: Position, from: Square, deltas: [number, number][], moves: Move[]) {
  const piece = pos.board[from] as Piece;
  const file = fileOf(from);
  const rank = rankOf(from);
  for (const [df, dr] of deltas) {
    const f = file + df;
    const r = rank + dr;
    if (!onBoard(f, r)) continue;
    const to = indexOf(f, r);
    const target = pos.board[to];
    if (target && target.color === piece.color) continue;
    moves.push({ from, to, piece: piece.type, color: piece.color, captured: target?.type });
  }
}

function addSlideMoves(pos: Position, from: Square, dirs: [number, number][], moves: Move[]) {
  const piece = pos.board[from] as Piece;
  const file = fileOf(from);
  const rank = rankOf(from);
  for (const [df, dr] of dirs) {
    let f = file + df;
    let r = rank + dr;
    while (onBoard(f, r)) {
      const to = indexOf(f, r);
      const target = pos.board[to];
      if (target) {
        if (target.color !== piece.color) {
          moves.push({ from, to, piece: piece.type, color: piece.color, captured: target.type });
        }
        break;
      }
      moves.push({ from, to, piece: piece.type, color: piece.color });
      f += df;
      r += dr;
    }
  }
}

function addCastlingMoves(pos: Position, color: Color, moves: Move[]) {
  const enemy = opposite(color);
  const rank = color === 'w' ? 0 : 7;
  const kingFrom = indexOf(4, rank);
  const king = pos.board[kingFrom];
  if (!king || king.type !== 'k' || king.color !== color) return;
  if (isSquareAttacked(pos, kingFrom, enemy)) return;

  const canK = color === 'w' ? pos.castling.wk : pos.castling.bk;
  const canQ = color === 'w' ? pos.castling.wq : pos.castling.bq;

  if (canK) {
    const rook = pos.board[indexOf(7, rank)];
    const f5 = indexOf(5, rank);
    const f6 = indexOf(6, rank);
    if (
      rook && rook.type === 'r' && rook.color === color &&
      !pos.board[f5] && !pos.board[f6] &&
      !isSquareAttacked(pos, f5, enemy) && !isSquareAttacked(pos, f6, enemy)
    ) {
      moves.push({ from: kingFrom, to: f6, piece: 'k', color, castle: 'k' });
    }
  }
  if (canQ) {
    const rook = pos.board[indexOf(0, rank)];
    const d1 = indexOf(3, rank);
    const d2 = indexOf(2, rank);
    const b1 = indexOf(1, rank);
    if (
      rook && rook.type === 'r' && rook.color === color &&
      !pos.board[d1] && !pos.board[d2] && !pos.board[b1] &&
      !isSquareAttacked(pos, d1, enemy) && !isSquareAttacked(pos, d2, enemy)
    ) {
      moves.push({ from: kingFrom, to: d2, piece: 'k', color, castle: 'q' });
    }
  }
}

export function generatePseudoMoves(pos: Position, color: Color = pos.turn): Move[] {
  const moves: Move[] = [];
  for (let sq = 0; sq < 64; sq += 1) {
    const piece = pos.board[sq];
    if (!piece || piece.color !== color) continue;
    switch (piece.type) {
      case 'p':
        addPawnMoves(pos, sq, moves);
        break;
      case 'n':
        addStepMoves(pos, sq, KNIGHT_DELTAS, moves);
        break;
      case 'k':
        addStepMoves(pos, sq, KING_DELTAS, moves);
        break;
      case 'b':
        addSlideMoves(pos, sq, BISHOP_DIRS, moves);
        break;
      case 'r':
        addSlideMoves(pos, sq, ROOK_DIRS, moves);
        break;
      case 'q':
        addSlideMoves(pos, sq, [...BISHOP_DIRS, ...ROOK_DIRS], moves);
        break;
      default:
        break;
    }
  }
  addCastlingMoves(pos, color, moves);
  return moves;
}

export function makeMove(pos: Position, move: Move): Position {
  const next = clonePosition(pos);
  const moving = next.board[move.from];
  if (!moving) return next;

  next.board[move.from] = null;
  if (move.enPassant) {
    const capturedRank = rankOf(move.to) + (moving.color === 'w' ? -1 : 1);
    next.board[indexOf(fileOf(move.to), capturedRank)] = null;
  }
  next.board[move.to] = move.promotion
    ? { color: moving.color, type: move.promotion }
    : moving;

  if (move.castle) {
    const rank = rankOf(move.from);
    if (move.castle === 'k') {
      next.board[indexOf(5, rank)] = next.board[indexOf(7, rank)];
      next.board[indexOf(7, rank)] = null;
    } else {
      next.board[indexOf(3, rank)] = next.board[indexOf(0, rank)];
      next.board[indexOf(0, rank)] = null;
    }
  }

  const castling: CastlingRights = { ...next.castling };
  if (moving.type === 'k') {
    if (moving.color === 'w') {
      castling.wk = false;
      castling.wq = false;
    } else {
      castling.bk = false;
      castling.bq = false;
    }
  }
  if (moving.type === 'r') {
    if (move.from === indexOf(0, 0)) castling.wq = false;
    if (move.from === indexOf(7, 0)) castling.wk = false;
    if (move.from === indexOf(0, 7)) castling.bq = false;
    if (move.from === indexOf(7, 7)) castling.bk = false;
  }
  if (move.to === indexOf(0, 0)) castling.wq = false;
  if (move.to === indexOf(7, 0)) castling.wk = false;
  if (move.to === indexOf(0, 7)) castling.bq = false;
  if (move.to === indexOf(7, 7)) castling.bk = false;
  next.castling = castling;

  next.ep = null;
  if (moving.type === 'p' && Math.abs(rankOf(move.to) - rankOf(move.from)) === 2) {
    next.ep = indexOf(fileOf(move.from), (rankOf(move.from) + rankOf(move.to)) / 2);
  }

  const isCapture = Boolean(move.captured) || Boolean(move.enPassant);
  next.halfmove = moving.type === 'p' || isCapture ? 0 : pos.halfmove + 1;
  if (moving.color === 'b') next.fullmove = pos.fullmove + 1;
  next.turn = opposite(pos.turn);
  return next;
}

export function generateLegalMoves(pos: Position, color: Color = pos.turn): Move[] {
  const legal: Move[] = [];
  for (const move of generatePseudoMoves(pos, color)) {
    const next = makeMove(pos, move);
    if (!inCheck(next, color)) legal.push(move);
  }
  return legal;
}

export function findLegalMove(pos: Position, from: Square, to: Square, promotion?: PieceType): Move | null {
  const moves = generateLegalMoves(pos);
  const candidates = moves.filter((m) => m.from === from && m.to === to);
  if (candidates.length === 0) return null;
  if (promotion) {
    return candidates.find((m) => m.promotion === promotion) ?? candidates[0];
  }
  const promo = candidates.find((m) => m.promotion === 'q');
  return promo ?? candidates[0];
}

export function hasInsufficientMaterial(pos: Position): boolean {
  const pieces = pos.board.filter(Boolean) as Piece[];
  if (pieces.length > 4) return false;
  const nonKings = pieces.filter((p) => p.type !== 'k');
  if (nonKings.length === 0) return true;
  if (nonKings.length === 1 && (nonKings[0].type === 'b' || nonKings[0].type === 'n')) return true;
  if (nonKings.length === 2 && nonKings.every((p) => p.type === 'b')) {
    const colors = new Set(nonKings.map((p) => p.color));
    return colors.size === 1;
  }
  return false;
}

export function positionKey(pos: Position): string {
  return toFEN(pos).split(' ').slice(0, 4).join(' ');
}
