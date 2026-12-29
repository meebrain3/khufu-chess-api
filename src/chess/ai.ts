import { generateLegalMoves, makeMove } from './board';
import { Color, Move, PieceType, Position } from './types';

const VALUES: Record<PieceType, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

// Simple piece-square nudges: centralise, advance pawns, keep the king home early.
const CENTER = [0, 1, 2, 3, 3, 2, 1, 0];

function squareBonus(type: PieceType, sq: number, color: Color): number {
  const file = sq & 7;
  const rank = sq >> 3;
  const relativeRank = color === 'w' ? rank : 7 - rank;
  const center = CENTER[file] + CENTER[rank];
  switch (type) {
    case 'p':
      return relativeRank * 6 + center * 2;
    case 'n':
    case 'b':
      return center * 6;
    case 'r':
      return relativeRank * 2;
    case 'q':
      return center * 2;
    case 'k':
      return relativeRank > 1 ? -center * 2 : center;
    default:
      return 0;
  }
}

export function evaluate(pos: Position, forColor: Color): number {
  let score = 0;
  for (let sq = 0; sq < 64; sq += 1) {
    const piece = pos.board[sq];
    if (!piece) continue;
    const value = VALUES[piece.type] + squareBonus(piece.type, sq, piece.color);
    score += piece.color === forColor ? value : -value;
  }
  return score;
}

function orderMoves(moves: Move[]): Move[] {
  return moves
    .slice()
    .sort((a, b) => (b.captured ? VALUES[b.captured] : 0) - (a.captured ? VALUES[a.captured] : 0));
}

function negamax(pos: Position, color: Color, depth: number, alpha: number, beta: number): number {
  if (depth === 0) return evaluate(pos, color);
  const moves = orderMoves(generateLegalMoves(pos, color));
  if (moves.length === 0) {
    // Mate or stalemate: prefer faster mates.
    return -100000 + (4 - depth) * 100;
  }
  let best = -Infinity;
  let a = alpha;
  for (const move of moves) {
    const next = makeMove(pos, move);
    const score = -negamax(next, color === 'w' ? 'b' : 'w', depth - 1, -beta, -a);
    if (score > best) best = score;
    if (best > a) a = best;
    if (a >= beta) break;
  }
  return best;
}

/** Pick a move for the given side. Depth 2 is instant, depth 3 is a good club player. */
export function chooseMove(pos: Position, color: Color, depth = 2, seed = Date.now()): Move | null {
  const moves = orderMoves(generateLegalMoves(pos, color));
  if (moves.length === 0) return null;
  let bestScore = -Infinity;
  let best: Move[] = [];
  let rng = seed % 2147483647;
  const random = () => {
    rng = (rng * 48271) % 2147483647;
    return rng / 2147483647;
  };
  for (const move of moves) {
    const next = makeMove(pos, move);
    const score =
      -negamax(next, color === 'w' ? 'b' : 'w', depth - 1, -Infinity, Infinity) +
      random() * 6; // tiny jitter so repeated games differ
    if (score > bestScore + 0.001) {
      bestScore = score;
      best = [move];
    } else if (Math.abs(score - bestScore) < 0.001) {
      best.push(move);
    }
  }
  return best[Math.floor(random() * best.length)] ?? moves[0];
}
