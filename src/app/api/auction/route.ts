import { NextResponse, type NextRequest } from 'next/server';
import {
  AuctionError,
  applyAction,
  applyOnce,
  canEnter,
  isOwner,
  makeRoom,
  roomView,
  type Actor,
  type RoomAction,
} from '@/lib/auction';
import { command, uuid, type AccountPayload, type RoomPayload } from '@/lib/contracts';
import {
  captainCodeFor,
  createAdmin,
  limit,
  newGuest,
  newRoomCode,
  openRoomCode,
  readActor,
  signInAdmin,
  validCaptainCode,
  validRoomCode,
  writeActor,
} from '@/lib/session';
import { localMode, store, type Stored } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const privateHeaders = { 'Cache-Control': 'private, no-store' };

function json<T>(body: T, status = 200) {
  return NextResponse.json(body, { status, headers: privateHeaders });
}

function problem(error: unknown) {
  if (error instanceof AuctionError) return json({ error: error.message }, error.status);
  console.error('Auctionly request failed', error instanceof Error ? error.name : 'database operation');
  return json({ error: 'Auctionly could not complete the request. Try again.' }, 503);
}

function payloadFor({ room, revision }: Stored, actor: Actor): RoomPayload {
  const owner = isOwner(room, actor);
  return {
    room: roomView(room, actor),
    revision,
    code: owner && room.sealedCode ? openRoomCode(room.sealedCode) : null,
    captainCodes:
      owner && room.config
        ? Object.fromEntries(room.config.teams.map((team) => [team.id, captainCodeFor(room.id, team.id)]))
        : null,
    live: !localMode() && canEnter(room, actor) && room.status !== 'published',
    serverNow: new Date().toISOString(),
  };
}

async function readRoom(id: string): Promise<Stored> {
  const result = await store().read(id);
  if (!result) throw new AuctionError('This auction room could not be found.', 404);
  return result;
}

export async function GET(request: NextRequest) {
  try {
    const actor = readActor(request);
    const id = request.nextUrl.searchParams.get('room');
    if (!id) {
      const admin = actor?.role === 'admin';
      return json<AccountPayload>({ admin, rooms: admin ? await store().list(actor.id) : [] });
    }
    if (!uuid.safeParse(id).success) throw new AuctionError('Enter a valid auction room link or ID.', 422);
    const record = await readRoom(id);
    const visitor = actor ?? newGuest();
    const after = request.nextUrl.searchParams.get('after');
    if (actor && after === String(record.revision) && canEnter(record.room, actor))
      return new NextResponse(null, { status: 204, headers: privateHeaders });
    const response = json(payloadFor(record, visitor));
    return actor ? response : writeActor(response, visitor);
  } catch (error) {
    return problem(error);
  }
}

async function bodyOf(request: NextRequest): Promise<unknown> {
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none')
    throw new AuctionError('Open Auctionly directly to continue.', 403);
  if (origin && origin !== request.nextUrl.origin && new URL(origin).host !== request.headers.get('host'))
    throw new AuctionError('Open Auctionly directly to continue.', 403);
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    throw new AuctionError('Send a JSON request.', 415);
  const max = 1024 * 1024;
  const reader = request.body?.getReader();
  if (!reader) throw new AuctionError('The request was empty.', 400);
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > max) {
      await reader.cancel();
      throw new AuctionError('The auction setup is too large. Use a smaller player list.', 413);
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AuctionError('The request was invalid.', 400);
  }
}

export async function POST(request: NextRequest) {
  let guest: Actor | null = null;
  try {
    const parsed = command.safeParse(await bodyOf(request));
    if (!parsed.success) throw new AuctionError('Check the details and try again.', 422);
    const input = parsed.data;
    if (input.kind === 'signUp' || input.kind === 'signIn') {
      const registering = input.kind === 'signUp';
      await limit(
        request,
        `admin-${input.kind}`,
        input.email,
        registering ? 4 : 12,
        registering ? 20 : 60,
        10 * 60,
      );
      const authenticate = registering ? createAdmin : signInAdmin;
      return writeActor(json({ admin: true }), await authenticate(input.email, input.password));
    }
    if (input.kind === 'signOut') return writeActor(json({ admin: false }), null);

    const existing = readActor(request);
    const actor = existing ?? (guest = newGuest());
    if (input.kind === 'create') {
      if (actor.role !== 'admin') throw new AuctionError('Sign in to create a room.', 401);
      const room = makeRoom(
        input.requestId,
        actor,
        input.title,
        input.visibility,
        input.visibility === 'private' ? newRoomCode() : null,
      );
      if (await store().insert(room)) return json(payloadFor({ room, revision: 1 }, actor), 201);
      const record = await readRoom(room.id);
      if (
        !isOwner(record.room, actor) ||
        input.title !== record.room.title ||
        input.visibility !== record.room.visibility
      )
        throw new AuctionError('This request ID has already been used.');
      return json(payloadFor(record, actor));
    }

    if (input.kind === 'join') {
      let record = await readRoom(input.roomId);
      if (!canEnter(record.room, actor)) {
        if (record.room.status === 'draft')
          throw new AuctionError(
            'The admin is still setting up this room. Try again after they confirm setup.',
            409,
          );
        await limit(request, `room-code:${input.roomId}`, actor.id, 8, 40, 10 * 60);
        if (!validRoomCode(input.code, record.room.sealedCode))
          throw new AuctionError('That room code is incorrect.', 403);
        for (let i = 0; i < 8 && !canEnter(record.room, actor); i++) {
          const owner: Actor = { id: record.room.ownerId, role: 'admin' };
          const room = applyAction(record.room, owner, { type: 'grantEntry', actorId: actor.id });
          record = (await store().save(room, record.revision))
            ? { room, revision: record.revision + 1 }
            : await readRoom(input.roomId);
        }
        if (!canEnter(record.room, actor))
          throw new AuctionError('The room is busy. Try joining again.', 503);
      }
      const response = json(payloadFor(record, actor));
      return guest ? writeActor(response, guest) : response;
    }

    const { action } = input;
    const roomAction: RoomAction =
      action.type === 'requestTeam' ? { type: action.type, teamId: action.teamId } : action;
    for (let i = 0; i < 8; i++) {
      const record = await readRoom(input.roomId);
      if (i === 0 && action.type === 'requestTeam') {
        if (!canEnter(record.room, actor)) throw new AuctionError('Join this room before continuing.', 403);
        await limit(request, `captain-code:${record.room.id}`, actor.id, 8, 80, 10 * 60);
        if (!validCaptainCode(record.room.id, action.teamId, action.captainCode))
          throw new AuctionError('That code does not match the selected team.', 403);
      }
      const next = applyOnce(record.room, actor, input.requestId, roomAction);
      if (next && !(await store().save(next, record.revision))) continue;
      const response = json(payloadFor(next ? { room: next, revision: record.revision + 1 } : record, actor));
      return guest ? writeActor(response, guest) : response;
    }
    throw new AuctionError('The room is busy. Try the same action again.', 503);
  } catch (error) {
    const response = problem(error);
    return guest ? writeActor(response, guest) : response;
  }
}
