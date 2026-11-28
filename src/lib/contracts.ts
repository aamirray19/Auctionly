import { z } from 'zod';
import { MAX_MONEY, UNITS } from './money.ts';
import type { RoomView } from './auction.ts';
import type { RoomSummary } from './store.ts';

export const uuid = z.uuid();
const code = z
  .string()
  .trim()
  .regex(/^\d{6}$/);
const captainCode = z
  .string()
  .max(32)
  .transform((value) => value.replace(/[\s-]/g, '').toUpperCase())
  .pipe(z.string().regex(/^[0-9A-HJKMNP-TV-Z]{10}$/));
const email = z
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
const password = z
  .string()
  .min(1)
  .max(72)
  .refine((value) => new TextEncoder().encode(value).length <= 72);
const name = z.string().trim().min(1).max(120);
const amount = z.int().min(0).max(MAX_MONEY);
const lotKey = z.string().regex(/^[1-9]\d*:[a-f0-9-]{36}$/);
const config = z.object({
  names: z.array(name).min(1).optional(),
  players: z.array(z.object({
    name,
    age: z.int().min(0).max(120).nullable().optional(),
    position: z.string().trim().max(80).nullable().optional(),
  })).min(1).optional(),
  unit: z.enum(UNITS),
  allocation: z.enum(['equal', 'custom']),
  base: amount.min(1),
  increment: amount.min(1),
  maxPlayers: z.int().min(1).max(10000),
  timerSeconds: z.int().min(10).max(3600),
  teams: z
    .array(z.object({ id: uuid, name, captain: name, budget: amount }))
    .min(1)
    .max(200),
});

const action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('configure'), config }),
  z.object({
    type: z.literal('schedule'),
    local: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
    zone: z.string().max(80),
  }),
  z.object({ type: z.literal('requestTeam'), teamId: uuid, captainCode }),
  z.object({
    type: z.literal('decideRequest'),
    actorId: uuid,
    decision: z.enum(['approve', 'decline', 'revoke']),
  }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('clearSchedule') }),
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('publish') }),
  z.object({ type: z.literal('bid'), teamId: uuid, lotKey, amount }),
  z.object({ type: z.literal('sold'), lotKey, bidNumber: z.int().min(1) }),
  z.object({ type: z.literal('unsold'), lotKey }),
  z.object({ type: z.literal('advance'), lotKey }),
]);

export const command = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('signUp'), email, password: password.min(8) }),
  z.object({ kind: z.literal('signIn'), email, password }),
  z.object({ kind: z.literal('signOut') }),
  z.object({
    kind: z.literal('create'),
    requestId: uuid,
    title: z.string().trim().min(1).max(100),
    visibility: z.enum(['public', 'private']),
  }),
  z.object({ kind: z.literal('join'), roomId: uuid, code }),
  z.object({ kind: z.literal('action'), roomId: uuid, requestId: uuid, action }),
]);

export type PublicAction = z.input<typeof action>;
export type Command = z.input<typeof command>;
export type RoomPayload = {
  room: RoomView;
  revision: number;
  code: string | null;
  captainCodes: Record<string, string> | null;
  live: boolean;
  serverNow: string;
};
export type AccountPayload = { admin: boolean; rooms: RoomSummary[] };
