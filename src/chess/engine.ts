import {
  generateLegalMoves,
  hasInsufficientMaterial,
  inCheck,
  makeMove,
  parseFEN,
  positionKey,
  toFEN,
} from './board';
import { Color, GameStatus, Move, PieceType, Position, START_FEN, squareName } from './types';

export interface GameState {
  position: Position;
  history: Move[];
  /** FEN of every position that has occurred, for threefold repetition. */
  seen: string[];
}

export function newGame(fen: string = START_FEN): GameState {
  const position = parseFEN(fen);
  return { position, history: [], seen: [positionKey(position)] };
}

export function gameStatus(state: GameState): GameStatus {
  const { position } = state;
  const moves = generateLegalMoves(position);
  const checked = inCheck(position, position.turn);

  if (moves.length === 0) return checked ? 'checkmate' : 'stalemate';
  if (position.halfmove >= 100) return 'draw-50';
  if (hasInsufficientMaterial(position)) return 'draw-material';
  const key = positionKey(position);
  if (state.seen.filter((k) => k === key).length >= 3) return 'draw-repetition';
  return checked ? 'check' : 'playing';
}

export function applyMove(state: GameState, move: Move): GameState {
  const position = makeMove(state.position, move);
  const key = positionKey(position);
  return {
    position,
    history: [...state.history, move],
    seen: [...state.seen, key],
  };
}

export function legalMovesFor(state: GameState, sq: number): Move[] {
  return generateLegalMoves(state.position).filter((m) => m.from === sq);
}

const PIECE_LETTERS: Record<PieceType, string> = {
  k: 'K',
  q: 'Q',
  r: 'R',
  b: 'B',
  n: 'N',
  p: '',
};

/** Standard algebraic notation for a legal move in the given position. */
export function toSAN(state: GameState, move: Move): string {
  const next = makeMove(state.position, move);
  const status = gameStatus(applyMove(state, move));
  const suffix =
    status === 'checkmate' ? '#' : status === 'check' ? '+' : '';

  if (move.castle === 'k') return `O-O${suffix}`;
  if (move.castle === 'q') return `O-O-O${suffix}`;

  if (move.piece === 'p') {
    const capture = move.captured ? `${'abcdefgh'[move.from & 7]}x` : '';
    const promotion = move.promotion ? `=${PIECE_LETTERS[move.promotion]}` : '';
    return `${capture}${squareName(move.to)}${promotion}${suffix}`;
  }

  const legal = generateLegalMoves(state.position);
  const rivals = legal.filter(
    (m) => m.piece === move.piece && m.to === move.to && m.from !== move.from,
  );
  let disambiguation = '';
  if (rivals.length > 0) {
    const sameFile = rivals.some((m) => (m.from & 7) === (move.from & 7));
    const sameRank = rivals.some((m) => m.from >> 3 === move.from >> 3);
    if (!sameFile) disambiguation = 'abcdefgh'[move.from & 7];
    else if (!sameRank) disambiguation = String((move.from >> 3) + 1);
    else disambiguation = squareName(move.from);
  }

  const capture = move.captured ? 'x' : '';
  return `${PIECE_LETTERS[move.piece]}${disambiguation}${capture}${squareName(move.to)}${suffix}`;
}

export function moveNumberLabel(state: GameState): string {
  const n = state.position.fullmove;
  return state.position.turn === 'w' ? `${n}.` : `${n}...`;
}

/** Split the move history into numbered pairs for display. */
export function movePairs(history: Move[], state: GameState): { n: number; white: string; black?: string }[] {
  const rows: { n: number; white: string; black?: string }[] = [];
  let cursor = newGame(state.position ? START_FEN : START_FEN);
  // Replay from the start position stored with the game.
  cursor = { position: parseFEN(START_FEN), history: [], seen: [positionKey(parseFEN(START_FEN))] };
  history.forEach((move, i) => {
    const san = toSAN(cursor, move);
    cursor = applyMove(cursor, move);
    if (i % 2 === 0) rows.push({ n: Math.floor(i / 2) + 1, white: san });
    else rows[rows.length - 1].black = san;
  });
  return rows;
}

export function otherSide(c: Color): Color {
  return c === 'w' ? 'b' : 'w';
}

export { toFEN };
