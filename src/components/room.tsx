'use client';

import {
  CalendarClock,
  Check,
  Copy,
  Globe,
  KeyRound,
  Layers3,
  Link2,
  LockKeyhole,
  Radio,
  Settings2,
  Share2,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { RoomView } from '@/lib/auction';
import type { PublicAction, RoomPayload } from '@/lib/contracts';
import { api, errorMessage, RequestError } from '@/lib/client';
import { formatMoney } from '@/lib/money';
import { CaptainPanel, LiveAuction, Results, TeamBudgets } from './stage';
import { SetupWizard } from './setup';
import { Button, Dialog, Header, Loading, Notice, Select, StatusPill } from './shared';

export type SendAction = (action: PublicAction, onError?: (message: string) => void) => Promise<boolean>;

export function AuctionRoom({ id, waiting = false }: { id: string; waiting?: boolean }) {
  const router = useRouter();
  const [payload, setPayload] = useState<RoomPayload | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [clockOffset, setClockOffset] = useState(0);
  const [editing, setEditing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [code, setCode] = useState('');
  const operation = useRef<string | null>(null);
  const remembered = useRef<{ content: string; id: string } | null>(null);
  const latest = useRef<RoomPayload | null>(null);
  const endpoint = `?room=${encodeURIComponent(id)}`;

  const update = useCallback((incoming: RoomPayload) => {
    if (latest.current && incoming.revision < latest.current.revision) return;
    latest.current = incoming;
    setClockOffset(Date.parse(incoming.serverNow) - Date.now());
    setPayload(incoming);
  }, []);

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const previous = latest.current;
      try {
        const data = await api<RoomPayload | null>(
          `${endpoint}${previous ? `&after=${previous.revision}` : ''}`,
          undefined,
          signal,
        );
        if (signal?.aborted) return;
        if (data) update(data);
        setReconnecting(false);
        if (!previous) setError('');
      } catch (err) {
        if (signal?.aborted) return;
        if (previous) setReconnecting(true);
        else setError(errorMessage(err));
      }
    },
    [endpoint, update],
  );

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  const access = payload?.room.access;
  const status = payload?.room.status;
  const live = payload?.live;
  useEffect(() => {
    const room = payload?.room;
    if (!room || room.access !== 'ok') return;
    if (waiting && (room.status !== 'lobby' || !room.myTeamId)) router.replace(`/room/${id}`);
    if (!waiting && room.status === 'lobby' && room.myTeamId && !room.isAdmin)
      router.replace(`/room/${id}/waiting`);
  }, [payload, waiting, id, router]);
  useEffect(() => {
    if (!access || access === 'code' || status === 'published') return;
    const controller = new AbortController();
    let checking = false;
    let checkAgain = false;
    let pushConnected = false;
    async function check() {
      if (controller.signal.aborted) return;
      if (checking) {
        checkAgain = true;
        return;
      }
      checking = true;
      try {
        await refresh(controller.signal);
      } finally {
        checking = false;
        if (checkAgain) {
          checkAgain = false;
          void check();
        }
      }
    }
    const stream = live ? new EventSource(`/api/auction/live${endpoint}`) : null;
    stream?.addEventListener('room', () => {
      pushConnected = true;
      void check();
    });
    stream?.addEventListener('error', () => {
      pushConnected = false;
      void check();
    });
    let ticks = 0;
    const timer = setInterval(() => {
      ticks++;
      if (!document.hidden && (!pushConnected || ticks % 5 === 0)) void check();
    }, 1200);
    const whenVisible = () => {
      if (!document.hidden) void check();
    };
    document.addEventListener('visibilitychange', whenVisible);
    window.addEventListener('online', whenVisible);
    return () => {
      controller.abort();
      clearInterval(timer);
      stream?.close();
      document.removeEventListener('visibilitychange', whenVisible);
      window.removeEventListener('online', whenVisible);
    };
  }, [access, status, live, endpoint, refresh]);

  const send: SendAction = async (action, onError = setError) => {
    if (operation.current) return false;
    const content = JSON.stringify(action);
    if (remembered.current?.content !== content) remembered.current = { content, id: crypto.randomUUID() };
    operation.current = remembered.current.id;
    setBusy(true);
    setError('');
    try {
      update(
        await api<RoomPayload>('', { kind: 'action', roomId: id, requestId: operation.current, action }),
      );
      remembered.current = null;
      return true;
    } catch (err) {
      if (err instanceof RequestError && err.status >= 400 && err.status < 500) remembered.current = null;
      onError(errorMessage(err));
      void refresh();
      return false;
    } finally {
      operation.current = null;
      setBusy(false);
    }
  };

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      update(await api<RoomPayload>('', { kind: 'join', roomId: id, code }));
      setCode('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const room = payload?.room;
  if (waiting && room?.access === 'ok' && room.status === 'lobby' && room.myTeamId) {
    const team = room.teams.find((item) => item.id === room.myTeamId);
    return (
      <>
        <Header><Link className="button button-plain" href="/">Home</Link></Header>
        <main className="shell app-main" id="main">
          <div className="page-heading"><div><StatusPill status={room.status} /><h1>{room.title}</h1></div></div>
          <section className="panel panel-pad captain-waiting">
            <span className="feature-icon"><Users size={24} /></span>
            <h2>Captain waiting room</h2>
            <p>You are approved for <strong>{team?.name}</strong>. Bidding opens when the admin starts the auction.</p>
            <p className="muted">{room.claimedTeams.length} of {room.teams.length} teams have an approved captain.</p>
            <p className="muted">The first player will appear when bidding begins.</p>
          </section>
          <Notice tone="neutral" message={reconnecting ? 'Reconnecting. Waiting for the latest room state.' : undefined} />
          <Notice message={error} />
        </main>
      </>
    );
  }
  return (
    <>
      <Header>
        {room?.isAdmin && (
          <Link className="button button-secondary" href="/admin">
            <Layers3 size={17} /> My rooms
          </Link>
        )}
        {room?.access === 'ok' && (
          <Button kind="secondary" onClick={() => setSharing(true)}>
            <Share2 size={17} /> Share room
          </Button>
        )}
      </Header>
      <main id="main" className="shell app-main">
        {!room &&
          (error ? (
            <section className="panel empty-state">
              <h1>Unable to open the room</h1>
              <Notice message={error} />
              <Button
                kind="secondary"
                onClick={() => {
                  setError('');
                  void refresh();
                }}
              >
                Try again
              </Button>
            </section>
          ) : (
            <Loading>Opening auction room…</Loading>
          ))}
        {room?.access === 'code' && (
          <section className="panel auth-panel">
            <span className="feature-icon">
              <LockKeyhole size={24} />
            </span>
            <h1>Private auction</h1>
            <p className="muted">Enter the six-digit code shared by the room admin.</p>
            <form className="stack" onSubmit={join}>
              <label>
                Room code
                <input
                  autoFocus
                  autoComplete="off"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  placeholder="000000"
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />
              </label>
              <Notice message={error} />
              <Button type="submit" busy={busy}>
                <KeyRound size={18} /> Join room
              </Button>
            </form>
          </section>
        )}
        {room?.access === 'unavailable' && (
          <section className="panel empty-state">
            <span className="feature-icon">
              <Settings2 size={23} />
            </span>
            <h1>The admin is setting up this room</h1>
            <p>The auction lobby will appear once setup is confirmed.</p>
          </section>
        )}
        {room?.access === 'ok' && (
          <>
            <div className="page-heading room-heading">
              <div>
                <div className="room-flags">
                  <StatusPill status={room.status} />
                  <span className="room-visibility">
                    {room.visibility === 'private' ? <LockKeyhole size={15} /> : <Globe size={15} />}
                    {room.visibility === 'private' ? 'Private room' : 'Public room'}
                  </span>
                </div>
                <h1>{room.title}</h1>
              </div>
              {room.isAdmin && room.status === 'lobby' && !editing && (
                <Button
                  kind="secondary"
                  onClick={() => {
                    setError('');
                    setEditing(true);
                  }}
                >
                  <Settings2 size={17} /> Edit setup
                </Button>
              )}
              {room.isAdmin && (room.status === 'live' || room.status === 'paused') && (
                <Button
                  kind="secondary"
                  busy={busy}
                  onClick={() => void send({ type: room.status === 'live' ? 'pause' : 'resume' })}
                >
                  {room.status === 'live' ? 'Pause auction' : 'Resume auction'}
                </Button>
              )}
            </div>
            <Notice
              tone="neutral"
              message={
                reconnecting ? 'Reconnecting. The screen shows the last saved auction state.' : undefined
              }
            />
            <Notice message={error} />
            {(room.status === 'draft' || (room.status === 'lobby' && editing)) && room.isAdmin && (
              <SetupWizard
                title={room.title}
                visibility={room.visibility}
                initial={room.config}
                busy={busy}
                onSave={async (config) => {
                  const saved = await send({ type: 'configure', config });
                  if (saved) setEditing(false);
                  return saved;
                }}
                onCancel={
                  room.status === 'lobby'
                    ? () => {
                        setError('');
                        setEditing(false);
                      }
                    : undefined
                }
              />
            )}
            {room.status === 'lobby' && !editing && (
              <Lobby room={room} busy={busy} send={send} captainCodes={payload?.captainCodes ?? null} />
            )}
            {(room.status === 'live' || room.status === 'paused') && (
              <LiveAuction
                room={room}
                send={send}
                busy={busy}
                reconnecting={reconnecting}
                clockOffset={clockOffset}
                captainCodes={payload?.captainCodes ?? null}
              />
            )}
            {(room.status === 'review' || room.status === 'published') && (
              <Results room={room} send={send} busy={busy} />
            )}
          </>
        )}
      </main>
      {sharing && room?.access === 'ok' && (
        <ShareRoom
          id={id}
          visibility={room.visibility}
          code={payload?.code ?? null}
          onClose={() => setSharing(false)}
        />
      )}
    </>
  );
}

function Lobby({
  room,
  busy,
  send,
  captainCodes,
}: {
  room: RoomView;
  busy: boolean;
  send: SendAction;
  captainCodes: RoomPayload['captainCodes'];
}) {
  const [scheduling, setScheduling] = useState(false);
  const [local, setLocal] = useState(room.schedule?.local ?? '');
  const [zone, setZone] = useState(room.schedule?.zone ?? 'UTC');
  const [zones, setZones] = useState<string[]>(['UTC']);
  const [saved, setSaved] = useState('');
  useEffect(() => {
    const current = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const values = Intl.supportedValuesOf('timeZone');
    setZones([...new Set([current, room.schedule?.zone ?? 'UTC', 'UTC', ...values])]);
    if (!room.schedule) setZone(current);
  }, [room.schedule?.zone]);

  async function schedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await send({ type: 'schedule', local, zone })) {
      setScheduling(false);
      setSaved('Scheduled time saved.');
    }
  }

  return (
    <div className="stage-grid">
      <div className="stack">
        <section className="panel panel-pad lobby-panel">
          <span className="feature-icon">
            <CalendarClock size={24} />
          </span>
          <div className="section-heading">
            <h2>Auction lobby</h2>
            <p>
              {room.isAdmin
                ? 'Your setup is confirmed. Start when the teams are ready.'
                : 'Bidding opens when the admin starts the auction.'}
            </p>
          </div>
          {room.schedule && (
            <div className="schedule-summary">
              <CalendarClock size={21} />
              <div>
                <strong>
                  {new Intl.DateTimeFormat('en', {
                    timeZone: room.schedule.zone,
                    dateStyle: 'full',
                    timeStyle: 'short',
                  }).format(new Date(room.schedule.instant))}
                </strong>
                <span>{room.schedule.zone}</span>
              </div>
            </div>
          )}
          <div className="lobby-stats">
            <span>
              <Users size={18} />
              {room.teams.length} teams
            </span>
            <span>
              <Radio size={18} />
              {room.playerCount} {room.playerCount === 1 ? 'player' : 'players'}
            </span>
            {room.base !== null && <span>Base {formatMoney(room.base, room.unit)}</span>}
            {room.increment !== null && <span>Raise {formatMoney(room.increment, room.unit)}</span>}
          </div>
          {room.isAdmin && (
            <>
              <Notice tone="success" message={saved} />
              <div className="actions">
                <Button busy={busy} disabled={room.maxPlayers === null || room.timerSeconds === null || room.claimedTeams.length !== room.teams.length} onClick={() => void send({ type: 'start' })}>
                  <Radio size={18} /> Start now
                </Button>
                <Button
                  kind="secondary"
                  onClick={() => {
                    setSaved('');
                    setScheduling(!scheduling);
                  }}
                >
                  {room.schedule ? 'Reschedule' : 'Schedule a time'}
                </Button>
                <Button
                  kind="plain"
                  onClick={async () => {
                    if (await send({ type: 'clearSchedule' })) {
                      setScheduling(false);
                      setSaved('The room will wait here until you start.');
                    }
                  }}
                  disabled={busy}
                >
                  Start manually later
                </Button>
              </div>
              {room.claimedTeams.length !== room.teams.length && (
                <p className="form-hint">Approve a captain for every team before starting ({room.claimedTeams.length} of {room.teams.length} ready).</p>
              )}
              {(room.maxPlayers === null || room.timerSeconds === null) && <p className="form-hint">Edit and confirm setup to add the player limit and timer.</p>}
              {scheduling && (
                <form className="schedule-form stack" onSubmit={schedule}>
                  <div className="field-grid">
                    <label>
                      Date and local time
                      <input
                        type="datetime-local"
                        value={local}
                        onChange={(event) => setLocal(event.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Time zone
                      <Select
                        aria-label="Time zone"
                        value={zone}
                        onChange={(event) => setZone(event.target.value)}
                      >
                        {zones.map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </Select>
                    </label>
                  </div>
                  <div className="actions">
                    <Button type="submit" busy={busy}>
                      Save time
                    </Button>
                    <Button type="button" kind="plain" onClick={() => setScheduling(false)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              )}
            </>
          )}
        </section>
        <CaptainPanel room={room} busy={busy} send={send} captainCodes={captainCodes} />
      </div>
      <TeamBudgets room={room} />
    </div>
  );
}

function ShareRoom({
  id,
  visibility,
  code,
  onClose,
}: {
  id: string;
  visibility: RoomView['visibility'];
  code: string | null;
  onClose: () => void;
}) {
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const link = `${window.location.origin}/room/${id}`;
  async function copy(value: string, caption: string) {
    setNotice('');
    setError('');
    try {
      await navigator.clipboard.writeText(value);
      setNotice(`${caption} copied.`);
    } catch {
      setError('Copy is unavailable. Select the text to copy it manually.');
    }
  }
  return (
    <Dialog title="Share auction room" onClose={onClose}>
      <div className="stack">
        <p className="muted">
          {visibility === 'private'
            ? 'Guests need the room link and the code from the admin.'
            : 'Anyone with the link can join this room.'}
        </p>
        <label>
          Room link
          <input readOnly value={link} onFocus={(event) => event.target.select()} />
        </label>
        <Button kind="secondary" onClick={() => void copy(link, 'Room link')}>
          <Link2 size={18} /> Copy room link
        </Button>
        {code && (
          <>
            <label>
              Room code
              <input
                className="code-field"
                readOnly
                value={code}
                onFocus={(event) => event.target.select()}
              />
            </label>
            <Button kind="secondary" onClick={() => void copy(code, 'Room code')}>
              <Copy size={17} /> Copy room code
            </Button>
          </>
        )}
        <Notice tone="success" message={notice} />
        <Notice message={error} />
        <div className="dialog-actions">
          <Button onClick={onClose}>
            <Check size={18} /> Done
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
