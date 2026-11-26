'use client';

import {
  CalendarClock,
  Gavel,
  KeyRound,
  Layers3,
  LockKeyhole,
  LogOut,
  Plus,
  Radio,
  Users,
  Globe,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Visibility } from '@/lib/auction';
import type { AccountPayload, RoomPayload } from '@/lib/contracts';
import { api, errorMessage } from '@/lib/client';
import { Button, Dialog, Header, Loading, Notice, StatusPill } from './shared';

export function Admin({ startCreate }: { startCreate: boolean }) {
  const router = useRouter();
  const [account, setAccount] = useState<AccountPayload | null>(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(startCreate);
  const [title, setTitle] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('public');
  const [busy, setBusy] = useState(false);
  const createAttempt = useRef<{ content: string; id: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api<AccountPayload>('', undefined, controller.signal)
      .then(setAccount)
      .catch((err) => {
        if (!controller.signal.aborted) setError(errorMessage(err));
      });
    return () => controller.abort();
  }, []);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = JSON.stringify({ title, visibility });
    if (createAttempt.current?.content !== content)
      createAttempt.current = { content, id: crypto.randomUUID() };
    setBusy(true);
    setError('');
    try {
      const data = await api<RoomPayload>('', {
        kind: 'create',
        requestId: createAttempt.current.id,
        title,
        visibility,
      });
      router.push(`/room/${data.room.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError('');
    try {
      await api('', { kind: 'signOut' });
      router.push('/');
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <Header>
        <Link className="button button-plain" href="/">
          <Gavel size={17} /> Home
        </Link>
        {account?.admin && (
          <Button kind="plain" busy={busy && !creating} onClick={signOut}>
            <LogOut size={17} /> Sign out
          </Button>
        )}
      </Header>
      <main className="shell app-main" id="main">
        {!account && (error ? <Notice message={error} /> : <Loading />)}
        {account && !account.admin && (
          <SignIn onSignIn={async () => setAccount(await api<AccountPayload>())} />
        )}
        {account?.admin && (
          <>
            <div className="page-heading">
              <div>
                <h1>My rooms</h1>
                <p>Open a saved auction or set up a new one.</p>
              </div>
              <Button
                onClick={() => {
                  setError('');
                  setCreating(true);
                }}
              >
                <Plus size={20} /> Create an auction
              </Button>
            </div>
            {!creating && <Notice message={error} />}
            {account.rooms.length ? (
              <div className="room-grid">
                {account.rooms.map((room) => (
                  <Link className="panel room-tile" key={room.id} href={`/room/${room.id}`}>
                    <div className="tile-top">
                      <span className="feature-icon">
                        <Gavel size={21} />
                      </span>
                      <StatusPill status={room.status} />
                    </div>
                    <h2>{room.title}</h2>
                    <div className="tile-meta">
                      <span>
                        <Users size={16} />
                        {room.teamCount} {room.teamCount === 1 ? 'team' : 'teams'}
                      </span>
                      <span>
                        <Radio size={16} />
                        {room.playerCount} {room.playerCount === 1 ? 'player' : 'players'}
                      </span>
                      <span>
                        {room.visibility === 'private' ? <LockKeyhole size={16} /> : <Globe size={16} />}
                        {room.visibility === 'private' ? 'Private' : 'Public'}
                      </span>
                    </div>
                    {room.schedule && (
                      <div className="tile-schedule">
                        <CalendarClock size={15} />
                        {room.schedule.local.replace('T', ' ')} · {room.schedule.zone}
                      </div>
                    )}
                  </Link>
                ))}
              </div>
            ) : (
              <section className="panel empty-state">
                <span className="feature-icon">
                  <Layers3 size={22} />
                </span>
                <h2>No rooms yet</h2>
                <p>Your auction rooms will appear here after you create them.</p>
              </section>
            )}
          </>
        )}
      </main>
      {account?.admin && creating && (
        <Dialog
          title="Create an auction"
          onClose={() => {
            if (!busy) setCreating(false);
          }}
        >
          <form className="stack" onSubmit={create}>
            <label>
              Room name
              <input
                autoFocus
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g. Sunday League Auction"
                maxLength={100}
                required
              />
            </label>
            <fieldset>
              <legend>Room access</legend>
              <div className="choice-grid">
                {(['public', 'private'] as const).map((option) => (
                  <label key={option} className={`choice ${visibility === option ? 'selected' : ''}`}>
                    <input
                      type="radio"
                      name="visibility"
                      checked={visibility === option}
                      onChange={() => setVisibility(option)}
                    />
                    {option === 'public' ? <Globe size={21} /> : <LockKeyhole size={21} />}
                    <strong>{option === 'public' ? 'Public' : 'Private'}</strong>
                    <small>
                      {option === 'public'
                        ? 'Anyone with the room link can join.'
                        : 'Guests need the link and a room code.'}
                    </small>
                  </label>
                ))}
              </div>
            </fieldset>
            <Notice message={error} />
            <div className="dialog-actions">
              <Button busy={busy} type="submit">
                <Plus size={19} /> Create room
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}

function SignIn({ onSignIn }: { onSignIn: () => Promise<void> }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [registering, setRegistering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (new TextEncoder().encode(password).length > 72) {
      setError('Use a shorter password. The limit is 72 bytes.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('', { kind: registering ? 'signUp' : 'signIn', email: email.trim(), password });
      setPassword('');
      await onSignIn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel auth-panel">
      <span className="feature-icon">
        <KeyRound size={24} />
      </span>
      <h1>{registering ? 'Create an admin account' : 'Sign in as admin'}</h1>
      <p className="muted">
        {registering
          ? 'Choose an email address and password to manage your auctions.'
          : 'Sign in to create an auction or reopen a room you manage.'}
      </p>
      <form className="stack" onSubmit={submit}>
        <label>
          Email address
          <input
            autoFocus
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="username"
            placeholder="you@example.com"
            required
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={registering ? 'new-password' : 'current-password'}
            minLength={registering ? 8 : undefined}
            maxLength={72}
            aria-describedby={registering ? 'admin-password-hint' : undefined}
            required
          />
        </label>
        {registering && (
          <small id="admin-password-hint" className="muted">
            Use at least 8 characters.
          </small>
        )}
        <Notice message={error} />
        <Button type="submit" busy={busy}>
          {registering ? 'Create account' : 'Sign in'}
        </Button>
        <Button
          type="button"
          kind="plain"
          disabled={busy}
          onClick={() => {
            setRegistering(!registering);
            setPassword('');
            setError('');
          }}
        >
          {registering ? 'Back to sign in' : 'Create an admin account'}
        </Button>
      </form>
    </section>
  );
}
