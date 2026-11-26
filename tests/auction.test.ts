import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { command } from '../src/lib/contracts.ts';
import {
  applyAction,
  applyOnce,
  makeRoom,
  roomView,
  type Actor,
  type Room,
  type RoomAction,
} from '../src/lib/auction.ts';

const admin: Actor = { id: randomUUID(), role: 'admin' };
const remote: Actor = { id: randomUUID(), role: 'guest' };
const viewer: Actor = { id: randomUUID(), role: 'guest' };
const roomId = randomUUID();

test('admin account creation and sign-in use passwords', () => {
  const email = 'Admin@example.test';
  const password = ' example-password ';
  assert.deepEqual(command.parse({ kind: 'signUp', email, password }), {
    kind: 'signUp',
    email: 'admin@example.test',
    password,
  });
  assert.equal(command.safeParse({ kind: 'signUp', email, password: 'short' }).success, false);
  assert.equal(command.safeParse({ kind: 'signUp', email, password: 'é'.repeat(37) }).success, false);
  assert.equal(command.safeParse({ kind: 'signIn', email, password }).success, true);
  assert.equal(command.safeParse({ kind: 'sendCode', email }).success, false);
});

test('team requests require a code and accept the format shown to the admin', () => {
  const envelope = { kind: 'action', roomId, requestId: randomUUID() };
  const action = { type: 'requestTeam', teamId: randomUUID() };
  assert.equal(command.safeParse({ ...envelope, action }).success, false);
  const parsed = command.parse({ ...envelope, action: { ...action, captainCode: 'abcde-fghjk' } });
  assert.deepEqual(parsed, { ...envelope, action: { ...action, captainCode: 'ABCDEFGHJK' } });
});

function state(visibility: 'public' | 'private' = 'public') {
  let room = makeRoom(
    roomId,
    admin,
    'League auction',
    visibility,
    visibility === 'private' ? 'encrypted' : null,
  );
  function act(actor: Actor, action: RoomAction) {
    room = applyAction(room, actor, action, new Date('2026-11-25T12:00:00Z'));
  }
  act(admin, {
    type: 'configure',
    config: {
      names: ['Alex', 'Sam', 'Robin'],
      allocation: 'custom',
      unit: 'Cr',
      base: 10_000,
      increment: 5_000,
      teams: [
        { id: randomUUID(), name: 'Falcons', captain: 'Jordan', budget: 15_000 },
        { id: randomUUID(), name: 'Titans', captain: 'Casey', budget: 50_000 },
      ],
    },
  });
  return {
    act,
    get room(): Room {
      return room;
    },
  };
}

test('hybrid bidding shares one price and settles the winning team exactly once', () => {
  const event = state();
  const [falcons, titans] = event.room.config!.teams;
  event.act(remote, { type: 'requestTeam', teamId: titans.id });
  event.act(admin, { type: 'decideRequest', actorId: remote.id, decision: 'approve' });
  event.act(admin, { type: 'start' });
  const lot = roomView(event.room, remote).current!;
  const bid = { type: 'bid' as const, lotKey: lot.key, teamId: falcons.id, amount: 10_000 };
  assert.throws(() => event.act(viewer, bid), /approved/);
  event.act(admin, bid);
  assert.throws(() => event.act(remote, { ...bid, teamId: titans.id }), /price changed/);
  event.act(remote, { ...bid, teamId: titans.id, amount: 15_000 });
  assert.throws(() => event.act(admin, { ...bid, amount: 20_000 }), /budget/);
  assert.throws(() => event.act(admin, { type: 'unsold', lotKey: lot.key }), /accepted bid/);
  assert.throws(
    () => event.act(admin, { type: 'sold', lotKey: lot.key, bidNumber: 1 }),
    /leading bid changed/,
  );
  event.act(admin, { type: 'sold', lotKey: lot.key, bidNumber: 2 });
  assert.throws(() => event.act(admin, { type: 'sold', lotKey: lot.key, bidNumber: 2 }), /open player/);
  assert.deepEqual(
    roomView(event.room, admin).teams.map((team) => team.remaining),
    [15_000, 35_000],
  );
  assert.equal(roomView(event.room, remote).current!.outcome!.status, 'sold');
});

test('paused bidding resumes and each unsold player returns once before publication', () => {
  const event = state();
  event.act(admin, { type: 'schedule', local: '2026-11-26T14:00', zone: 'Asia/Kolkata' });
  assert.equal(roomView(event.room, admin).status, 'lobby');
  assert.equal(event.room.schedule?.instant, '2026-11-26T08:30:00Z');
  assert.notDeepEqual(
    event.room.players.map((player) => player.name),
    ['Alex', 'Sam', 'Robin'],
  );
  event.act(admin, { type: 'start' });
  const opening = roomView(event.room, admin).current!;
  event.act(admin, { type: 'pause' });
  assert.throws(
    () =>
      event.act(admin, {
        type: 'bid',
        lotKey: opening.key,
        teamId: event.room.config!.teams[0].id,
        amount: 10_000,
      }),
    /paused/,
  );
  event.act(admin, { type: 'resume' });
  const rounds: number[] = [];
  while (event.room.status === 'live') {
    const active = roomView(event.room, admin).current!;
    rounds.push(active.round);
    event.act(admin, { type: 'unsold', lotKey: active.key });
    event.act(admin, { type: 'advance', lotKey: active.key });
  }
  assert.deepEqual(rounds, [1, 1, 1, 2, 2, 2]);
  assert.equal(roomView(event.room, viewer).results, null);
  event.act(admin, { type: 'publish' });
  assert.equal(roomView(event.room, viewer).results?.unsold.length, 3);
});

test('private room views and captain permissions are scoped to the approved session', () => {
  const event = state('private');
  assert.equal(roomView(event.room, viewer).access, 'code');
  event.act(admin, { type: 'grantEntry', actorId: remote.id });
  const teamId = event.room.config!.teams[0].id;
  event.act(remote, { type: 'requestTeam', teamId });
  event.act(admin, { type: 'decideRequest', actorId: remote.id, decision: 'approve' });
  assert.equal(roomView(event.room, remote).myTeamId, teamId);
  assert.equal(roomView(event.room, remote).config, null);
  assert.equal(roomView(event.room, viewer).access, 'code');
  event.act(admin, { type: 'decideRequest', actorId: remote.id, decision: 'revoke' });
  assert.equal(roomView(event.room, remote).myTeamId, null);
});

test('an exact retry reuses the sale receipt and a different payload cannot reuse its key', () => {
  const event = state();
  event.act(admin, { type: 'start' });
  const active = roomView(event.room, admin).current!;
  const team = event.room.config!.teams[0];
  event.act(admin, { type: 'bid', lotKey: active.key, teamId: team.id, amount: active.nextBid });
  const key = randomUUID();
  const action = { type: 'sold' as const, lotKey: active.key, bidNumber: 1 };
  const sold = applyOnce(event.room, admin, key, action)!;
  assert.equal(applyOnce(sold, admin, key, action), null);
  assert.equal(sold.remaining[team.id], team.budget - active.nextBid);
  assert.throws(() => applyOnce(sold, admin, key, { ...action, bidNumber: 2 }), /already been used/);
});
