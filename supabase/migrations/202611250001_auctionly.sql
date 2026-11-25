begin;

create table public.auctionly_rooms (
  id uuid primary key,
  owner_id uuid not null,
  revision bigint not null default 1,
  state jsonb not null,
  created_at timestamptz not null default now()
);

create index auctionly_rooms_by_owner on public.auctionly_rooms (owner_id, created_at desc);

create table public.auctionly_rate_limits (
  bucket text primary key,
  attempts integer not null,
  expires_at timestamptz not null
);

create table public.auctionly_room_revisions (
  room_id uuid primary key references public.auctionly_rooms(id) on delete cascade,
  revision bigint not null
);

alter table public.auctionly_rooms enable row level security;
alter table public.auctionly_rate_limits enable row level security;
alter table public.auctionly_room_revisions enable row level security;
revoke all on public.auctionly_rooms, public.auctionly_rate_limits, public.auctionly_room_revisions from public, anon, authenticated;
grant select, insert, update on public.auctionly_rooms to service_role;
grant select, insert, update, delete on public.auctionly_rate_limits to service_role;
grant select on public.auctionly_room_revisions to service_role;

create function public.auctionly_sync_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.auctionly_room_revisions (room_id, revision) values (new.id, new.revision)
  on conflict (room_id) do update set revision = excluded.revision;
  return new;
end;
$$;

revoke all on function public.auctionly_sync_revision() from public, anon, authenticated;
create trigger auctionly_sync_revision after insert or update of revision on public.auctionly_rooms
for each row execute function public.auctionly_sync_revision();

alter publication supabase_realtime add table public.auctionly_room_revisions;

create function public.auctionly_take_rate(p_bucket text, p_limit integer, p_seconds integer) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  current_attempts integer;
  current_time_point timestamptz := statement_timestamp();
begin
  insert into public.auctionly_rate_limits as counter (bucket, attempts, expires_at)
  values (p_bucket, 1, current_time_point + make_interval(secs => p_seconds))
  on conflict (bucket) do update set
    attempts = case when counter.expires_at <= current_time_point then 1 else least(counter.attempts + 1, p_limit + 1) end,
    expires_at = case when counter.expires_at <= current_time_point then excluded.expires_at else counter.expires_at end
  returning attempts into current_attempts;
  return current_attempts <= p_limit;
end;
$$;

revoke all on function public.auctionly_take_rate(text, integer, integer) from public, anon, authenticated;
grant execute on function public.auctionly_take_rate(text, integer, integer) to service_role;

commit;
