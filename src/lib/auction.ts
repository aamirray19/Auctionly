import { createHash, randomInt, randomUUID } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import { MAX_MONEY, UNITS, type Unit } from './money.ts';

export type Actor = { id: string; role: 'admin' | 'guest' };
export type Visibility = 'public' | 'private';
export type Status = 'draft' | 'lobby' | 'live' | 'paused' | 'review' | 'published';
export type Team = { id: string; name: string; captain: string; budget: number };
export type PlayerSeed = { name: string; age?: number | null; position?: string | null };
export type Config = {
  teams: Team[];
  allocation: 'equal' | 'custom';
  unit: Unit;
  base: number;
  increment: number;
  maxPlayers: number;
  timerSeconds: number;
  names?: string[];
  players?: PlayerSeed[];
};
export type Player = { id: string } & PlayerSeed;
export type Schedule = { instant: string; zone: string; local: string };
export type Bid = { number: number; teamId: string; amount: number; via: 'admin' | 'captain'; at: string };
export type Outcome = { status: 'sold'; teamId: string; price: number } | { status: 'unsold' };
export type Request = {
  actorId: string;
  teamId: string;
  status: 'pending' | 'approved' | 'declined' | 'revoked';
  at: string;
};
type Lot = { bids: Bid[]; outcome: Outcome | null; deadline?: string };

export type Room = {
  id: string;
  ownerId: string;
  title: string;
  visibility: Visibility;
  sealedCode: string | null;
  createdAt: string;
  status: Status;
  config: Config | null;
  schedule: Schedule | null;
  players: Player[];
  round: number;
  pausedAt: string | null;
  order: string[];
  position: number;
  lots: Record<string, Lot>;
  remaining: Record<string, number>;
  requests: Record<string, Request>;
  entries: Record<string, true>;
  receipts: Record<string, string>;
};

export type RoomAction =
  | { type: 'configure'; config: Config }
  | { type: 'schedule'; local: string; zone: string }
  | { type: 'grantEntry'; actorId: string }
  | { type: 'requestTeam'; teamId: string }
  | { type: 'decideRequest'; actorId: string; decision: 'approve' | 'decline' | 'revoke' }
  | { type: 'start' | 'clearSchedule' | 'pause' | 'resume' | 'publish' }
  | { type: 'bid'; lotKey: string; teamId: string; amount: number }
  | { type: 'sold'; lotKey: string; bidNumber: number }
  | { type: 'unsold' | 'advance'; lotKey: string };

export type Result = { player: Player; outcome: Outcome; round: number };
export type RoomView = {
  access: 'ok' | 'code' | 'unavailable';
  id: string;
  title: string;
  visibility: Visibility;
  isAdmin: boolean;
  status: Status;
  config: Config | null;
  unit: Unit | null;
  base: number | null;
  increment: number | null;
  schedule: Schedule | null;
  playerCount: number;
  teams: Array<Team & { remaining: number; bought: number; maxBid: number }>;
  maxPlayers: number | null;
  timerSeconds: number | null;
  current: {
    key: string;
    player: Player;
    round: number;
    number: number;
    total: number;
    nextBid: number;
    highest: Bid | null;
    bids: Bid[];
    outcome: Outcome | null;
    deadline: string | null;
    pausedAt: string | null;
  } | null;
  myTeamId: string | null;
  request: Request | null;
  requests: Request[];
  claimedTeams: string[];
  myRoster: Result[];
  results: { entries: Result[]; unsold: Result[] } | null;
};

export class AuctionError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

function requireCondition(condition: unknown, message: string, status?: number): asserts condition {
  if (!condition) throw new AuctionError(message, status);
}

export function isOwner(room: Room, actor: Actor): boolean {
  return actor.role === 'admin' && actor.id === room.ownerId;
}

export function canEnter(room: Room, actor: Actor): boolean {
  return (
    isOwner(room, actor) ||
    (room.status !== 'draft' && (room.visibility === 'public' || !!room.entries[actor.id]))
  );
}

export function makeRoom(
  id: string,
  owner: Actor,
  title: string,
  visibility: Visibility,
  sealedCode: string | null,
): Room {
  requireCondition(owner.role === 'admin', 'Sign in to create a room.', 401);
  requireCondition(
    title.trim().length > 0 && title.trim().length <= 100,
    'Enter an auction name up to 100 characters.',
    422,
  );
  return {
    id,
    ownerId: owner.id,
    title: title.trim(),
    visibility,
    sealedCode,
    createdAt: new Date().toISOString(),
    status: 'draft',
    config: null,
    schedule: null,
    players: [],
    round: 1,
    pausedAt: null,
    order: [],
    position: 0,
    lots: {},
    remaining: {},
    requests: {},
    entries: {},
    receipts: {},
  };
}

function validateConfig(config: Config): Config {
  const teams = config.teams.map((team) => ({
    ...team,
    name: team.name.trim(),
    captain: team.captain.trim(),
  }));
  const seeds: PlayerSeed[] = config.players ?? config.names?.map((name) => ({ name })) ?? [];
  const players = seeds.map((player) => ({
    name: player.name.trim(),
    age: player.age ?? null,
    position: player.position?.trim() || null,
  }));
  const validMoney = (amount: number, min: number) =>
    Number.isSafeInteger(amount) && amount >= min && amount <= MAX_MONEY;
  requireCondition(
    teams.length > 0 && teams.every((team) => team.name && team.captain),
    'Enter a team name and captain for every team.',
    422,
  );
  requireCondition(
    new Set(teams.map((team) => team.name.toLowerCase())).size === teams.length,
    'Use a different name for each team.',
    422,
  );
  requireCondition(
    new Set(teams.map((team) => team.id)).size === teams.length,
    'Each team must have a unique identity.',
    422,
  );
  requireCondition(
    UNITS.includes(config.unit) && validMoney(config.base, 1) && validMoney(config.increment, 1),
    'Choose a unit and enter positive bid amounts.',
    422,
  );
  requireCondition(
    teams.every((team) => validMoney(team.budget, 0)),
    'Enter a valid starting budget for every team.',
    422,
  );
  requireCondition(
    config.allocation !== 'equal' || teams.every((team) => team.budget === teams[0].budget),
    'Equal allocation requires the same budget for each team.',
    422,
  );
  requireCondition(players.length > 0 && players.every((player) => player.name && player.name.length <= 120), 'Import valid player names.', 422);
  requireCondition(players.every((player) => (player.age === null || (Number.isInteger(player.age) && player.age >= 0 && player.age <= 120)) && (player.position === null || player.position.length <= 80)), 'Check player ages and positions.', 422);
  requireCondition(Number.isSafeInteger(config.maxPlayers) && config.maxPlayers > 0, 'Set a valid player limit for each team.', 422);
  requireCondition(Number.isSafeInteger(config.timerSeconds) && config.timerSeconds >= 10 && config.timerSeconds <= 3600, 'Set a timer from 10 seconds to 60 minutes.', 422);
  requireCondition(teams.length * config.maxPlayers >= players.length, 'Add enough team slots for every player.', 422);
  requireCondition(teams.every((team) => team.budget >= config.maxPlayers * config.base), 'Each team needs enough budget to fill its slots at the base price.', 422);
  return { ...config, teams, players };
}

function shufflePlayers(players: PlayerSeed[]): Player[] {
  const original = players.map((player) => ({ id: randomUUID(), ...player }));
  const shuffled = original.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  if (shuffled.length > 1 && shuffled.every((player, index) => player === original[index])) {
    const index = randomInt(1, shuffled.length);
    [shuffled[0], shuffled[index]] = [shuffled[index], shuffled[0]];
  }
  return shuffled;
}

export function resolveSchedule(local: string, zone: string): Schedule {
  try {
    requireCondition(/^[A-Za-z_+\-]+(?:\/[\w+\-]+)*$/.test(zone), 'Choose a valid time zone.', 422);
    const date = Temporal.PlainDateTime.from(local);
    const instant = date.toZonedDateTime(zone, { disambiguation: 'reject' }).toInstant().toString();
    return { instant, zone, local };
  } catch {
    throw new AuctionError('Choose a valid date and time in this time zone.', 422);
  }
}

function activeKey(room: Room): string {
  return `${room.round}:${room.order[room.position] ?? ''}`;
}

function activeLot(room: Room, key: string): Lot {
  requireCondition(room.status !== 'paused', 'The auction is paused.');
  requireCondition(
    room.status === 'live' && activeKey(room) === key && room.lots[key],
    'This player is no longer open.',
  );
  return room.lots[key];
}

function openLot(room: Room, now: Date) {
  room.lots[activeKey(room)] = {
    bids: [], outcome: null,
    ...(room.config!.timerSeconds === undefined ? {} : {
      deadline: new Date(now.getTime() + room.config!.timerSeconds * 1000).toISOString(),
    }),
  };
}

function advance(room: Room, key: string, now: Date) {
  const lot = activeLot(room, key);
  requireCondition(lot.outcome, 'Confirm the current player before continuing.');
  if (room.position + 1 < room.order.length) {
    room.position++;
  } else {
    const unsold = room.order.filter((id) => room.lots[`${room.round}:${id}`].outcome?.status === 'unsold');
    if (!unsold.length || (room.config!.maxPlayers === undefined && room.round >= 2)) {
      room.status = 'review';
      return;
    }
    room.round++;
    room.position = 0;
    room.order = unsold;
  }
  openLot(room, now);
}

function applyBid(
  room: Room,
  actor: Actor,
  admin: boolean,
  action: Extract<RoomAction, { type: 'bid' }>,
  now: Date,
) {
  const request = room.requests[actor.id];
  requireCondition(
    admin || (request?.status === 'approved' && request.teamId === action.teamId),
    'Only the approved captain can bid for this team.',
    403,
  );
  const lot = activeLot(room, action.lotKey);
  requireCondition(!lot.outcome, 'This is no longer an open player.');
  if (lot.deadline) requireCondition(now.getTime() < Date.parse(lot.deadline), 'Bidding time is up. Wait for the admin to confirm the outcome.');
  const last = lot.bids.at(-1);
  const next = last ? last.amount + room.config!.increment : room.config!.base;
  requireCondition(action.amount === next, 'The bid price changed. Review the new amount and try again.');
  requireCondition(Object.hasOwn(room.remaining, action.teamId), 'Choose a team.', 422);
  requireCondition(room.remaining[action.teamId] >= next, 'This team has insufficient budget.');
  if (room.config!.maxPlayers !== undefined) {
    const bought = Object.values(room.lots).filter((item) => item.outcome?.status === 'sold' && item.outcome.teamId === action.teamId).length;
    const slots = room.config!.maxPlayers - bought;
    requireCondition(slots > 0, 'This team has reached its player limit.');
    requireCondition(room.remaining[action.teamId] - next >= (slots - 1) * room.config!.base, 'This bid would leave too little for the remaining player slots.');
  }
  lot.bids.push({
    number: lot.bids.length + 1,
    teamId: action.teamId,
    amount: next,
    via: admin ? 'admin' : 'captain',
    at: now.toISOString(),
  });
}

function confirmOutcome(
  room: Room,
  action: Extract<RoomAction, { type: 'sold' }> | { type: 'unsold'; lotKey: string },
) {
  const lot = activeLot(room, action.lotKey);
  requireCondition(!lot.outcome, 'This is no longer an open player.');
  const bid = lot.bids.at(-1);
  if (action.type === 'unsold') {
    requireCondition(!bid, 'A player with an accepted bid cannot be marked unsold.');
    lot.outcome = { status: 'unsold' };
    return;
  }
  requireCondition(bid, 'A sale requires an accepted bid.');
  requireCondition(
    bid.number === action.bidNumber,
    'The leading bid changed. Review the new price before confirming.',
  );
  room.remaining[bid.teamId] -= bid.amount;
  lot.outcome = { status: 'sold', teamId: bid.teamId, price: bid.amount };
}

function decideRequest(room: Room, action: Extract<RoomAction, { type: 'decideRequest' }>) {
  const request = room.requests[action.actorId];
  requireCondition(request, 'This captain request is no longer available.');
  if (action.decision === 'revoke') {
    requireCondition(request.status === 'approved', 'Only an approved captain can be revoked.');
    request.status = 'revoked';
    return;
  }
  requireCondition(request.status === 'pending', 'This request has already been reviewed.');
  if (action.decision === 'approve') {
    requireCondition(
      !Object.values(room.requests).some(
        (other) => other.teamId === request.teamId && other.status === 'approved',
      ),
      'This team already has an approved captain.',
    );
  }
  request.status = action.decision === 'approve' ? 'approved' : 'declined';
}

export function applyAction(current: Room, actor: Actor, action: RoomAction, now = new Date()): Room {
  const admin = isOwner(current, actor);
  requireCondition(canEnter(current, actor), 'Join this room before continuing.', 403);
  if (action.type !== 'bid' && action.type !== 'requestTeam')
    requireCondition(admin, 'Only the room admin can do this.', 403);
  const room = structuredClone(current);
  switch (action.type) {
    case 'configure': {
      requireCondition(
        room.status === 'draft' || room.status === 'lobby',
        'Setup is locked after the auction starts.',
      );
      const config = validateConfig(action.config);
      const previous = room.config?.players ?? room.config?.names?.map((name) => ({ name }));
      if (JSON.stringify(previous) !== JSON.stringify(config.players))
        room.players = shufflePlayers(config.players!);
      const teams = new Set(config.teams.map((team) => team.id));
      room.requests = Object.fromEntries(
        Object.entries(room.requests).filter(([, request]) => teams.has(request.teamId)),
      );
      room.config = config;
      room.remaining = Object.fromEntries(config.teams.map((team) => [team.id, team.budget]));
      room.status = 'lobby';
      break;
    }
    case 'schedule':
      requireCondition(room.status === 'lobby', 'Confirm setup before scheduling the auction.');
      room.schedule = resolveSchedule(action.local, action.zone);
      requireCondition(
        Date.parse(room.schedule.instant) > now.getTime(),
        'Choose a time in the future.',
        422,
      );
      break;
    case 'clearSchedule':
      requireCondition(room.status === 'lobby', 'The schedule can only change before bidding begins.');
      room.schedule = null;
      break;
    case 'grantEntry':
      room.entries[action.actorId] = true;
      break;
    case 'requestTeam': {
      requireCondition(
        !admin && room.status === 'lobby',
        'Team requests are unavailable right now.',
        403,
      );
      requireCondition(
        room.config?.teams.some((team) => team.id === action.teamId),
        'Choose a valid team.',
        422,
      );
      requireCondition(
        !['pending', 'approved'].includes(room.requests[actor.id]?.status),
        'You already have a team request.',
      );
      requireCondition(
        !Object.values(room.requests).some(
          (request) => request.teamId === action.teamId && request.status === 'approved',
        ),
        'This team already has a captain.',
      );
      room.requests[actor.id] = {
        actorId: actor.id,
        teamId: action.teamId,
        status: 'pending',
        at: now.toISOString(),
      };
      break;
    }
    case 'decideRequest':
      decideRequest(room, action);
      break;
    case 'start':
      requireCondition(
        room.status === 'lobby' && room.config && room.players.length,
        'Confirm the auction setup before starting.',
      );
      requireCondition(Number.isInteger(room.config!.maxPlayers) && Number.isInteger(room.config!.timerSeconds), 'Edit and confirm setup to add a player limit and bidding timer.');
      requireCondition(room.config!.teams.every((team) => Object.values(room.requests).some((request) => request.teamId === team.id && request.status === 'approved')), 'Every team needs an approved captain before the auction can start.');
      room.status = 'live';
      room.order = room.players.map((player) => player.id);
      openLot(room, now);
      break;
    case 'pause':
      requireCondition(room.status === 'live', 'Only a live auction can be paused.');
      room.status = 'paused';
      room.pausedAt = now.toISOString();
      break;
    case 'resume':
      requireCondition(room.status === 'paused', 'Only a paused auction can be resumed.');
      if (room.pausedAt && room.lots[activeKey(room)].deadline) {
        const lot = room.lots[activeKey(room)];
        lot.deadline = new Date(Date.parse(lot.deadline!) + now.getTime() - Date.parse(room.pausedAt)).toISOString();
      }
      room.pausedAt = null;
      room.status = 'live';
      break;
    case 'bid':
      applyBid(room, actor, admin, action, now);
      break;
    case 'sold':
      confirmOutcome(room, action);
      break;
    case 'unsold':
      confirmOutcome(room, { type: 'unsold', lotKey: action.lotKey });
      break;
    case 'advance':
      advance(room, action.lotKey, now);
      break;
    case 'publish':
      requireCondition(room.status === 'review', 'Finish both auction rounds before publishing.');
      room.status = 'published';
      break;
  }
  return room;
}

export function applyOnce(room: Room, actor: Actor, requestId: string, action: RoomAction): Room | null {
  const key = `${actor.id}:${requestId}`;
  const fingerprint = createHash('sha256').update(JSON.stringify(action)).digest('base64url');
  if (room.receipts[key]) {
    requireCondition(room.receipts[key] === fingerprint, 'This request ID has already been used.');
    return null;
  }
  const next = applyAction(room, actor, action);
  next.receipts[key] = fingerprint;
  return next;
}

export function roomView(room: Room, actor: Actor): RoomView {
  const admin = isOwner(room, actor);
  const enter = canEnter(room, actor);
  const config = enter ? room.config : null;
  const request = enter ? (room.requests[actor.id] ?? null) : null;
  const key = activeKey(room);
  const lot = room.status === 'live' || room.status === 'paused' ? room.lots[key] : null;
  const player = lot && room.players.find((item) => item.id === room.order[room.position]);
  const highest = lot?.bids.at(-1) ?? null;
  const completed = enter
    ? room.players.flatMap((item) => {
          for (let round = room.round; round >= 1; round--) {
            const outcome = room.lots[`${round}:${item.id}`]?.outcome;
            if (outcome) return [{ player: item, outcome, round }];
          }
          return [];
        })
    : [];
  const resultEntries = enter && (room.status === 'published' || (admin && room.status === 'review')) ? completed : null;
  const myTeamId = request?.status === 'approved' ? request.teamId : null;
  return {
    access: enter ? 'ok' : room.status === 'draft' ? 'unavailable' : 'code',
    id: room.id,
    title: enter ? room.title : '',
    visibility: enter ? room.visibility : 'private',
    isAdmin: admin,
    status: enter ? room.status : 'lobby',
    config: admin ? config : null,
    unit: config?.unit ?? null,
    base: config?.base ?? null,
    increment: config?.increment ?? null,
    schedule: enter ? room.schedule : null,
    playerCount: enter ? room.players.length : 0,
    teams:
      config?.teams.map((team) => {
        const remaining = room.remaining[team.id] ?? team.budget;
        const bought = Object.values(room.lots).filter((item) => item.outcome?.status === 'sold' && item.outcome.teamId === team.id).length;
        const slots = config.maxPlayers === undefined ? null : config.maxPlayers - bought;
        return { ...team, remaining, bought, maxBid: slots === null ? remaining : slots > 0 ? remaining - (slots - 1) * config.base : 0 };
      }) ?? [],
    maxPlayers: config?.maxPlayers ?? null,
    timerSeconds: config?.timerSeconds ?? null,
    current:
      config && lot && player
        ? {
            key,
            player,
            round: room.round,
            number: room.position + 1,
            total: room.order.length,
            nextBid: highest ? highest.amount + config.increment : config.base,
            highest,
            bids: lot.bids.slice(-20).reverse(),
            outcome: lot.outcome,
            deadline: lot.deadline ?? null,
            pausedAt: room.pausedAt ?? null,
          }
        : null,
    myTeamId,
    request,
    requests: admin ? Object.values(room.requests) : [],
    claimedTeams: enter
      ? Object.values(room.requests)
          .filter((item) => item.status === 'approved')
          .map((item) => item.teamId)
      : [],
    myRoster: myTeamId
      ? completed.filter((item) => item.outcome.status === 'sold' && item.outcome.teamId === myTeamId)
      : [],
    results: resultEntries
      ? { entries: resultEntries, unsold: resultEntries.filter((item) => item.outcome.status === 'unsold') }
      : null,
  };
}
