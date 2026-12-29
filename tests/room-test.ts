import { applyClientMove, createRoom, joinRoom, offerDraw, publicView, resign, resetRoom, respondToDraw } from '../src/roomLogic';
import { squareFromName } from '../src/chess/types';

let failures = 0;
function check(name: string, condition: boolean, detail = '') {
  if (condition) {
    console.log(`PASS ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const white = { sub: 'google-white', name: 'أحمد' };
const black = { sub: 'google-black', name: 'منى' };

let room = createRoom('KHUFU1', 'match-1', white);
check('room starts waiting', room.status === 'waiting');

const joined = joinRoom(room, black);
check('opponent joins', joined.ok && joined.room.status === 'playing');
room = joined.room;

const move = (sub: string, from: string, to: string) => {
  const outcome = applyClientMove(room, sub, { from: squareFromName(from), to: squareFromName(to) });
  if (outcome.ok) room = outcome.room;
  return outcome;
};

const e4 = move(white.sub, 'e2', 'e4');
check('white plays e4', e4.ok, e4.error);
check('SAN recorded', room.moves[0]?.san === 'e4', room.moves[0]?.san);

const outOfTurn = move(white.sub, 'd2', 'd4');
check('white cannot move twice', !outOfTurn.ok, outOfTurn.error);

const e5 = move(black.sub, 'e7', 'e5');
check('black replies e5', e5.ok, e5.error);

const illegal = move(white.sub, 'e4', 'e6');
check('illegal move rejected', !illegal.ok, illegal.error);

const view = publicView(room);
check('public view lists moves', view.movesSan.join(' ') === 'e4 e5', view.movesSan.join(' '));
check('public view turn is white', view.turn === 'w');

// Fool's mate through the room, from a fresh room.
let mateRoom = createRoom('KHUFU2', 'match-2', white);
mateRoom = joinRoom(mateRoom, black).room;
const play = (sub: string, from: string, to: string) => {
  const outcome = applyClientMove(mateRoom, sub, { from: squareFromName(from), to: squareFromName(to) });
  if (outcome.ok) mateRoom = outcome.room;
  return outcome;
};
play(white.sub, 'f2', 'f3');
play(black.sub, 'e7', 'e5');
play(white.sub, 'g2', 'g4');
const mate = play(black.sub, 'd8', 'h4');
check('checkmate finishes the room', mate.ok && mate.finished === true);
check('winner is black', mateRoom.result?.winner === 'b', JSON.stringify(mateRoom.result));
check('mate reason recorded', mateRoom.result?.reason === 'كش مات', mateRoom.result?.reason);

// Resign and draw
let drawRoom = joinRoom(createRoom('KHUFU3', 'match-3', white), black).room;
const offer = offerDraw(drawRoom, white.sub);
check('draw offer accepted by engine', offer.ok);
drawRoom = offer.room;
const declined = respondToDraw(drawRoom, black.sub, false);
check('draw declined keeps playing', declined.ok && declined.room.status === 'playing');
drawRoom = declined.room;
const accepted = respondToDraw({ ...drawRoom, drawOfferBy: 'w' }, black.sub, true);
check('accepted draw finishes', accepted.finished === true && accepted.room.result?.winner === null);

const quit = resign(joinRoom(createRoom('KHUFU4', 'match-4', white), black).room, white.sub);
check('resign gives the win to the opponent', quit.room.result?.winner === 'b');

// A player who is not in the room cannot move
const outsider = applyClientMove(room, 'someone-else', { from: 12, to: 28 });
check('outsider rejected', !outsider.ok);

// جولة جديدة في نفس الغرفة بعد ما المباراة تخلص
const twoPlayers = joinRoom(createRoom('KHUFU5', 'match-5', white), black).room;
const finishedRoom = resign(twoPlayers, white.sub).room;
check('finished room rejects moves', !applyClientMove(finishedRoom, black.sub, { from: 12, to: 28 }).ok);
check('rematch needs a player in the room', !resetRoom(finishedRoom, 'someone-else').ok);
check('rematch needs a finished game', !resetRoom(twoPlayers, white.sub).ok);
const fresh = resetRoom(finishedRoom, black.sub);
check('rematch clears the board', fresh.ok && fresh.room.moves.length === 0 && fresh.room.result === null);
check('rematch with both players resumes playing', fresh.ok && fresh.room.status === 'playing');
check('rematch keeps both players', !!fresh.room.white && !!fresh.room.black && fresh.room.white.sub === white.sub);
const afterReset = applyClientMove(fresh.room, white.sub, { from: squareFromName('e2'), to: squareFromName('e4') });
check('white can move after rematch', afterReset.ok);
const blackReply = applyClientMove(afterReset.room, black.sub, { from: squareFromName('e7'), to: squareFromName('e5') });
check('black replies after rematch', blackReply.ok);
const lonely = createRoom('KHUFU6', 'match-6', white);
const lonelyFinished = resign(lonely, white.sub).room;
const lonelyFresh = resetRoom(lonelyFinished, white.sub);
check('rematch with no opponent goes back to waiting', lonelyFresh.ok && lonelyFresh.room.status === 'waiting');
check('white plays alone after rematch', applyClientMove(lonelyFresh.room, white.sub, { from: squareFromName('d2'), to: squareFromName('d4') }).ok);

console.log(failures === 0 ? 'ALL ROOM TESTS PASSED' : `${failures} ROOM TEST FAILURES`);
process.exit(failures === 0 ? 0 : 1);
