// Core chess types for «شطرنج الملك خوفو».
// Board indexing: 0 = a1 ... 7 = h1, 8 = a2 ... 63 = h8.
// file = index & 7 (0 = a), rank = index >> 3 (0 = rank 1).

export type Color = 'w' | 'b';
export type PieceType = 'k' | 'q' | 'r' | 'b' | 'n' | 'p';
export type Square = number;

export interface Piece {
  color: Color;
  type: PieceType;
}

export type Board = (Piece | null)[];

export interface CastlingRights {
  wk: boolean;
  wq: boolean;
  bk: boolean;
  bq: boolean;
}

export interface Position {
  board: Board;
  turn: Color;
  castling: CastlingRights;
  ep: Square | null;
  halfmove: number;
  fullmove: number;
}

export interface Move {
  from: Square;
  to: Square;
  piece: PieceType;
  color: Color;
  captured?: PieceType;
  promotion?: PieceType;
  enPassant?: boolean;
  castle?: 'k' | 'q';
}

export type GameStatus =
  | 'playing'
  | 'check'
  | 'checkmate'
  | 'stalemate'
  | 'draw-50'
  | 'draw-material'
  | 'draw-repetition';

export const FILES = 'abcdefgh';
export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function squareName(sq: Square): string {
  return FILES[sq & 7] + ((sq >> 3) + 1);
}

export function squareFromName(name: string): Square {
  const file = FILES.indexOf(name[0]);
  const rank = parseInt(name[1], 10) - 1;
  return rank * 8 + file;
}

export function opposite(c: Color): Color {
  return c === 'w' ? 'b' : 'w';
}
