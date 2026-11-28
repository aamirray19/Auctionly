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
const secondCaptain: Actor = { id: randomUUID(), role: 'guest' };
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
  function act(actor: Actor, action: RoomAction, now = new Date('2026-11-25T12:00:00Z')) {
    room = applyAction(room, actor, action, now);
  }
  act(admin, {
    type: 'configure',
    config: {
      names: ['Alex', 'Sam', 'Robin'],
      allocation: 'custom',
      unit: 'Cr',
      base: 10_000,
      increment: 5_000,
      maxPlayers: 2,
      timerSeconds: 60,
      teams: [
        { id: randomUUID(), name: 'Falcons', captain: 'Jordan', budget: 25_000 },
        { id: randomUUID(), name: 'Titans', captain: 'Casey', budget: 50_000 },
      ],
    },
  });
  return {
    act,
    approveCaptains() {
      for (const [index, team] of room.config!.teams.entries()) {
        const captain = index === 0 ? secondCaptain : remote;
        act(captain, { type: 'requestTeam', teamId: team.id });
        act(admin, { type: 'decideRequest', actorId: captain.id, decision: 'approve' });
      }
    },
    get room(): Room {
      return room;
    },
  };
}

test('hybrid bidding shares one price and settles the winning team exactly once', () => {
  const event = state();
  const [falcons, titans] = event.room.config!.teams;
  event.approveCaptains();
  event.act(admin, { type: 'start' });
  const lot = roomView(event.room, remote).current!;
  const bid = { type: 'bid' as const, lotKey: lot.key, teamId: falcons.id, amount: 10_000 };
  assert.throws(() => event.act(viewer, bid), /approved/);
  event.act(admin, bid);
  assert.throws(() => event.act(remote, { ...bid, teamId: titans.id }), /price changed/);
  event.act(remote, { ...bid, teamId: titans.id, amount: 15_000 });
  assert.throws(() => event.act(admin, { ...bid, amount: 20_000 }), /remaining player slots/);
  assert.throws(() => event.act(admin, { type: 'unsold', lotKey: lot.key }), /accepted bid/);
  assert.throws(
    () => event.act(admin, { type: 'sold', lotKey: lot.key, bidNumber: 1 }),
    /leading bid changed/,
  );
  event.act(admin, { type: 'sold', lotKey: lot.key, bidNumber: 2 });
  assert.throws(() => event.act(admin, { type: 'sold', lotKey: lot.key, bidNumber: 2 }), /open player/);
  assert.deepEqual(
    roomView(event.room, admin).teams.map((team) => team.remaining),
    [25_000, 35_000],
  );
  assert.equal(roomView(event.room, remote).current!.outcome!.status, 'sold');
});

test('paused bidding resumes and unsold players keep returning until sold', () => {
  const event = state();
  event.approveCaptains();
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
  for (let index = 0; index < 9; index++) {
    const active = roomView(event.room, admin).current!;
    rounds.push(active.round);
    if (active.round < 3) event.act(admin, { type: 'unsold', lotKey: active.key });
    else {
      const team = event.room.config!.teams[index === 8 ? 1 : 0];
      event.act(admin, { type: 'bid', lotKey: active.key, teamId: team.id, amount: active.nextBid });
      event.act(admin, { type: 'sold', lotKey: active.key, bidNumber: 1 });
    }
    event.act(admin, { type: 'advance', lotKey: active.key });
  }
  assert.deepEqual(rounds, [1, 1, 1, 2, 2, 2, 3, 3, 3]);
  assert.equal(roomView(event.room, viewer).results, null);
  event.act(admin, { type: 'publish' });
  assert.equal(roomView(event.room, viewer).results?.unsold.length, 0);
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
  event.approveCaptains();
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

test('start requires an approved captain for every team and closes team requests', () => {
  const event = state();
  assert.throws(() => event.act(admin, { type: 'start' }), /approved captain/);
  event.approveCaptains();
  event.act(admin, { type: 'start' });
  assert.throws(() => event.act(viewer, { type: 'requestTeam', teamId: event.room.config!.teams[0].id }), /unavailable/);
});

test('bids reserve the base price for remaining roster slots and enforce the roster cap', () => {
  const event = state();
  event.approveCaptains();
  event.act(admin, { type: 'start' });
  const first = roomView(event.room, admin).current!;
  const titans = event.room.config!.teams[1];
  event.act(admin, { type: 'bid', lotKey: first.key, teamId: titans.id, amount: first.nextBid });
  event.act(admin, { type: 'sold', lotKey: first.key, bidNumber: 1 });
  event.act(admin, { type: 'advance', lotKey: first.key });
  const second = roomView(event.room, admin).current!;
  event.act(admin, { type: 'bid', lotKey: second.key, teamId: titans.id, amount: second.nextBid });
  event.act(admin, { type: 'sold', lotKey: second.key, bidNumber: 1 });
  event.act(admin, { type: 'advance', lotKey: second.key });
  const third = roomView(event.room, admin).current!;
  assert.throws(() => event.act(admin, { type: 'bid', lotKey: third.key, teamId: titans.id, amount: third.nextBid }), /player limit/);
});

test('a bid cannot spend the base-price reserve for future roster slots', () => {
  const event = state();
  event.approveCaptains();
  event.act(admin, { type: 'start' });
  const lot = roomView(event.room, admin).current!;
  const teamId = event.room.config!.teams[0].id;
  event.act(admin, { type: 'bid', lotKey: lot.key, teamId, amount: 10_000 });
  event.act(admin, { type: 'bid', lotKey: lot.key, teamId, amount: 15_000 });
  assert.throws(() => event.act(admin, { type: 'bid', lotKey: lot.key, teamId, amount: 20_000 }), /remaining player slots/);
});

test('player age and position survive setup and a captain sees purchased players', () => {
  const event = state();
  const config = event.room.config!;
  event.act(admin, {
    type: 'configure',
    config: {
      ...config,
      names: undefined,
      players: [
        { name: 'Alex Lee', age: 19, position: 'Keeper' },
        { name: 'Sam Ray', age: null, position: null },
        { name: 'Robin Das', age: 22, position: 'Defence' },
      ],
    },
  });
  event.approveCaptains();
  event.act(admin, { type: 'start' });
  const lot = roomView(event.room, admin).current!;
  assert.ok('age' in lot.player);
  const teamId = event.room.config!.teams[1].id;
  event.act(remote, { type: 'bid', teamId, lotKey: lot.key, amount: lot.nextBid });
  event.act(admin, { type: 'sold', lotKey: lot.key, bidNumber: 1 });
  assert.deepEqual(roomView(event.room, remote).myRoster.map((item) => item.player), [lot.player]);
  assert.deepEqual(roomView(event.room, viewer).myRoster, []);
});

test('timer closes bidding at zero but leaves the outcome for the admin', () => {
  const event = state();
  event.approveCaptains();
  event.act(admin, { type: 'start' });
  const current = roomView(event.room, admin).current!;
  assert.ok(current.deadline);
  assert.throws(() => event.act(admin, { type: 'bid', lotKey: current.key, teamId: event.room.config!.teams[0].id, amount: current.nextBid }, new Date('2026-11-25T12:01:00Z')), /time is up/);
  event.act(admin, { type: 'unsold', lotKey: current.key });
});

test('pausing preserves the remaining bidding time', () => {
  const event = state();
  event.approveCaptains();
  event.act(admin, { type: 'start' });
  const before = roomView(event.room, admin).current!;
  event.act(admin, { type: 'pause' }, new Date('2026-11-25T12:00:20Z'));
  event.act(admin, { type: 'resume' }, new Date('2026-11-25T12:02:20Z'));
  const after = roomView(event.room, admin).current!;
  assert.equal(Date.parse(after.deadline!) - Date.parse(before.deadline!), 120_000);
  event.act(admin, { type: 'bid', lotKey: after.key, teamId: event.room.config!.teams[0].id, amount: after.nextBid }, new Date('2026-11-25T12:02:40Z'));
});

test('setup needs affordable slots and enough places for every imported player', () => {
  const event = state();
  const config = event.room.config!;
  assert.throws(() => event.act(admin, { type: 'configure', config: { ...config, maxPlayers: 1 } }), /enough team slots/);
  assert.throws(() => event.act(admin, { type: 'configure', config: { ...config, teams: config.teams.map((team) => ({ ...team, budget: 10_000 })) } }), /enough budget/);
});
