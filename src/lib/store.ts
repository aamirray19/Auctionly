import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AuctionError, type Room } from './auction.ts';

export type Stored = { room: Room; revision: number };
export type RoomSummary = Pick<Room, 'id' | 'title' | 'status' | 'visibility' | 'schedule' | 'createdAt'> & {
  playerCount: number;
  teamCount: number;
};

interface Store {
  read(id: string): Promise<Stored | null>;
  list(owner: string): Promise<RoomSummary[]>;
  insert(room: Room): Promise<boolean>;
  save(room: Room, revision: number): Promise<boolean>;
  takeRate(bucket: string, limit: number, seconds: number): Promise<boolean>;
}

export function localMode(): boolean {
  return process.env.NODE_ENV === 'development' && !process.env.SUPABASE_URL;
}

export function localDirectory(): string {
  if (process.env.NODE_ENV !== 'development')
    throw new Error('Local storage is available in development only.');
  const folder =
    process.env.AUCTIONLY_E2E === '1'
      ? resolve(process.cwd(), '.auctionly/e2e')
      : resolve(process.cwd(), '.auctionly/data');
  mkdirSync(folder, { recursive: true });
  return folder;
}

const serverState = globalThis as typeof globalThis & {
  auctionlyLocalDb?: DatabaseSync;
  auctionlyStore?: Store;
  auctionlySupabase?: SupabaseClient;
};

export function localDatabase(): DatabaseSync {
  if (!localMode()) throw new Error('Local storage is available in development only.');
  if (serverState.auctionlyLocalDb) return serverState.auctionlyLocalDb;
  const db = new DatabaseSync(resolve(localDirectory(), 'auctionly.sqlite'));
  db.exec(`
    pragma journal_mode = WAL;
    pragma busy_timeout = 5000;
    create table if not exists rooms (id text primary key, owner_id text not null, revision integer not null, state text not null);
    create index if not exists rooms_owner on rooms(owner_id);
    create table if not exists rate_limits (bucket text primary key, attempts integer not null, expires integer not null);
    create table if not exists admin_credentials (email text primary key, salt text not null, password_hash text not null);
  `);
  serverState.auctionlyLocalDb = db;
  return db;
}

function summarize(room: Room): RoomSummary {
  const { id, title, status, visibility, schedule, createdAt } = room;
  return {
    id,
    title,
    status,
    visibility,
    schedule,
    createdAt,
    playerCount: room.players.length,
    teamCount: room.config?.teams.length ?? 0,
  };
}

class SqliteStore implements Store {
  async read(id: string) {
    const row = localDatabase().prepare('select revision, state from rooms where id = ?').get(id);
    return row ? { revision: Number(row.revision), room: JSON.parse(String(row.state)) as Room } : null;
  }
  async list(owner: string) {
    return localDatabase()
      .prepare('select state from rooms where owner_id = ? order by rowid desc')
      .all(owner)
      .map((row) => summarize(JSON.parse(String(row.state)) as Room));
  }
  async insert(room: Room) {
    return (
      localDatabase()
        .prepare(
          'insert into rooms (id, owner_id, revision, state) values (?, ?, 1, ?) on conflict do nothing',
        )
        .run(room.id, room.ownerId, JSON.stringify(room)).changes === 1
    );
  }
  async save(room: Room, revision: number) {
    return (
      localDatabase()
        .prepare('update rooms set state = ?, revision = revision + 1 where id = ? and revision = ?')
        .run(JSON.stringify(room), room.id, revision).changes === 1
    );
  }
  async takeRate(bucket: string, limit: number, seconds: number) {
    const now = Date.now();
    const db = localDatabase();
    db.prepare('delete from rate_limits where expires <= ?').run(now);
    const row = db
      .prepare(
        `insert into rate_limits (bucket, attempts, expires) values (?, 1, ?)
      on conflict (bucket) do update set attempts = min(rate_limits.attempts + 1, ?) returning attempts`,
      )
      .get(bucket, now + seconds * 1000, limit + 1);
    return Number(row?.attempts) <= limit;
  }
}

export function supabaseClient(purpose: 'data' | 'login' | 'live'): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key =
    purpose === 'login'
      ? process.env.SUPABASE_PUBLISHABLE_KEY
      : purpose === 'live'
        ? process.env.SUPABASE_REALTIME_KEY || process.env.SUPABASE_SECRET_KEY
        : process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new AuctionError('Auctionly’s server configuration is incomplete.', 503);
  if (purpose === 'data' && serverState.auctionlySupabase) return serverState.auctionlySupabase;
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  if (purpose === 'data') serverState.auctionlySupabase = client;
  return client;
}

class SupabaseStore implements Store {
  async read(id: string) {
    const { data, error } = await supabaseClient('data')
      .from('auctionly_rooms')
      .select('revision,state')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data ? { revision: Number(data.revision), room: data.state as Room } : null;
  }
  async list(owner: string) {
    const { data, error } = await supabaseClient('data')
      .from('auctionly_rooms')
      .select('state')
      .eq('owner_id', owner)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data.map((row) => summarize(row.state as Room));
  }
  async insert(room: Room) {
    const { error } = await supabaseClient('data')
      .from('auctionly_rooms')
      .insert({ id: room.id, owner_id: room.ownerId, state: room });
    if (error?.code === '23505') return false;
    if (error) throw error;
    return true;
  }
  async save(room: Room, revision: number) {
    const { data, error } = await supabaseClient('data')
      .from('auctionly_rooms')
      .update({ revision: revision + 1, state: room })
      .eq('id', room.id)
      .eq('revision', revision)
      .select('revision')
      .maybeSingle();
    if (error) throw error;
    return !!data;
  }
  async takeRate(bucket: string, limit: number, seconds: number) {
    const { data, error } = await supabaseClient('data').rpc('auctionly_take_rate', {
      p_bucket: bucket,
      p_limit: limit,
      p_seconds: seconds,
    });
    if (error) throw error;
    return data === true;
  }
}

export function store(): Store {
  return (serverState.auctionlyStore ??= localMode() ? new SqliteStore() : new SupabaseStore());
}
