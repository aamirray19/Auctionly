'use client';

import {
  Check,
  CircleDollarSign,
  Copy,
  Download,
  Gavel,
  History,
  Radio,
  ShieldCheck,
  Trophy,
  UserRound,
  Users,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { Bid, Player, RoomView } from '@/lib/auction';
import type { RoomPayload } from '@/lib/contracts';
import { resultsCsv } from '@/lib/csv';
import { formatMoney } from '@/lib/money';
import type { SendAction } from './room';
import { Button, Dialog, Notice, Select } from './shared';

type StageProps = { room: RoomView; busy: boolean; send: SendAction };
type CaptainAccessProps = StageProps & { captainCodes: RoomPayload['captainCodes'] };

function PlayerDetails({ player }: { player: Player }) {
  const details = [
    player.age === null || player.age === undefined ? null : `Age ${player.age}`,
    player.position || null,
  ].filter(Boolean);
  return details.length ? <small className="player-details">{details.join(' · ')}</small> : null;
}

export function TeamBudgets({ room }: { room: RoomView }) {
  return (
    <section className="panel panel-pad budget-panel">
      <div className="panel-heading">
        <span className="feature-icon">
          <CircleDollarSign size={21} />
        </span>
        <h2>Team budgets</h2>
      </div>
      <div className="budgets">
        {room.teams.map((team) => (
          <div className="budget-item" key={team.id}>
            <div className="budget-top">
              <div>
                <strong>{team.name}</strong>
                <small>{team.captain}</small>
              </div>
              <div className="budget-amount">
                <strong>{formatMoney(team.remaining, room.unit)}</strong>
                <small>remaining</small>
              </div>
            </div>
            <meter
              min={0}
              max={team.budget || 1}
              value={team.remaining}
              aria-label={`${team.name} remaining budget`}
            />
            <div className="budget-meta">
              <span>Starting {formatMoney(team.budget, room.unit)}</span>
              {room.maxPlayers !== null && <span>{team.bought} of {room.maxPlayers} players</span>}
              {room.myTeamId === team.id && <span className="team-caption">Your team</span>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function CaptainPanel({ room, busy, send, captainCodes }: CaptainAccessProps) {
  const [selection, setSelection] = useState('');
  const [captainCode, setCaptainCode] = useState('');
  const [requestError, setRequestError] = useState('');
  const [showCodes, setShowCodes] = useState(false);
  const available = room.teams.filter((team) => !room.claimedTeams.includes(team.id));
  const findTeam = (id?: string | null) => room.teams.find((team) => team.id === id);

  async function request(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRequestError('');
    if (selection && (await send({ type: 'requestTeam', teamId: selection, captainCode }, setRequestError))) {
      setCaptainCode('');
    }
  }

  if (room.isAdmin)
    return (
      <section className="panel panel-pad">
        <div className="panel-heading captain-access-heading">
          <span className="feature-icon">
            <Users size={21} />
          </span>
          <h2>Captain access</h2>
          {captainCodes && (
            <Button kind="secondary" onClick={() => setShowCodes(true)}>
              Captain codes
            </Button>
          )}
        </div>
        {room.requests.filter((item) => item.status === 'pending' || item.status === 'approved').length ===
          0 && <p className="muted">Captain requests will appear here when someone requests a team.</p>}
        <div className="request-list">
          {room.requests
            .filter((item) => item.status === 'pending' || item.status === 'approved')
            .map((item) => {
              const team = findTeam(item.teamId);
              return (
                <div className="request-row" key={item.actorId}>
                  <div>
                    <strong>{team?.name}</strong>
                    <small>
                      {team?.captain} · Request {item.actorId.slice(-6).toUpperCase()}
                    </small>
                  </div>
                  {item.status === 'approved' ? (
                    <div className="actions">
                      <span className="team-caption">Approved</span>
                      <Button
                        kind="secondary"
                        disabled={busy}
                        onClick={() =>
                          void send({ type: 'decideRequest', actorId: item.actorId, decision: 'revoke' })
                        }
                      >
                        Revoke
                      </Button>
                    </div>
                  ) : (
                    <div className="actions">
                      <Button
                        kind="secondary"
                        disabled={busy}
                        onClick={() =>
                          void send({ type: 'decideRequest', actorId: item.actorId, decision: 'decline' })
                        }
                      >
                        Decline
                      </Button>
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void send({ type: 'decideRequest', actorId: item.actorId, decision: 'approve' })
                        }
                      >
                        Approve
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
        </div>
        {showCodes && captainCodes && (
          <CaptainCodes teams={room.teams} codes={captainCodes} onClose={() => setShowCodes(false)} />
        )}
      </section>
    );

  if (room.myTeamId)
    return (
      <section className="panel panel-pad captain-approved">
        <div className="panel-heading">
          <span className="feature-icon">
            <ShieldCheck size={21} />
          </span>
          <div>
            <h2>Captain for {findTeam(room.myTeamId)?.name}</h2>
            <p className="muted">You can bid for this team from this browser.</p>
          </div>
        </div>
        <div className="captain-roster">
          <h3>Players bought ({room.myRoster.length})</h3>
          {room.myRoster.length ? (
            <ul className="bid-list">
              {room.myRoster.map(({ player, outcome }) => (
                <li key={player.id}>
                  <div><strong>{player.name}</strong><PlayerDetails player={player} /></div>
                  <strong>{outcome.status === 'sold' && formatMoney(outcome.price, room.unit)}</strong>
                </li>
              ))}
            </ul>
          ) : <p className="muted">No players bought yet.</p>}
        </div>
      </section>
    );
  if (room.request?.status === 'pending')
    return (
      <section className="panel panel-pad">
        <div className="panel-heading">
          <span className="feature-icon">
            <UserRound size={21} />
          </span>
          <div>
            <h2>Team request pending</h2>
            <p className="muted">
              Waiting for approval to bid for {findTeam(room.request.teamId)?.name}. Request{' '}
              {room.request.actorId.slice(-6).toUpperCase()}.
            </p>
          </div>
        </div>
      </section>
    );

  return (
    <section className="panel panel-pad">
      <div className="panel-heading">
        <span className="feature-icon">
          <UserRound size={21} />
        </span>
        <div>
          <h2>Bid as a captain</h2>
          <p className="muted">Enter the team code shared by the admin, then request approval to bid.</p>
        </div>
      </div>
      <Notice
        tone="neutral"
        message={
          room.request?.status === 'declined'
            ? 'The admin declined your previous request.'
            : room.request?.status === 'revoked'
              ? 'The admin removed your bidding access.'
              : undefined
        }
      />
      <Notice message={requestError} />
      {available.length ? (
        <form className="inline-form" onSubmit={request}>
          <label>
            Team
            <Select
              aria-label="Team"
              required
              value={selection}
              onChange={(event) => setSelection(event.target.value)}
            >
              <option value="">Choose your team</option>
              {available.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name} · {team.captain}
                </option>
              ))}
            </Select>
          </label>
          <label>
            Team code
            <input
              required
              maxLength={32}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={captainCode}
              onChange={(event) => {
                setCaptainCode(event.target.value);
                setRequestError('');
              }}
            />
          </label>
          <Button type="submit" busy={busy}>
            Request team
          </Button>
        </form>
      ) : (
        <p className="muted">Every team already has an approved captain. You can still watch the auction.</p>
      )}
    </section>
  );
}

function CaptainCodes({
  teams,
  codes,
  onClose,
}: {
  teams: RoomView['teams'];
  codes: Record<string, string>;
  onClose: () => void;
}) {
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function copy(code: string, team: string) {
    setNotice('');
    setError('');
    try {
      await navigator.clipboard.writeText(code);
      setNotice(`Code copied for ${team}.`);
    } catch {
      setError('Select the code in the field to copy it manually.');
    }
  }

  return (
    <Dialog title="Captain codes" onClose={onClose}>
      <div className="stack">
        <p className="muted">Share each code privately with that team’s captain.</p>
        {teams.map((team) => {
          const rawCode = codes[team.id];
          const code = `${rawCode.slice(0, 5)}-${rawCode.slice(5)}`;
          return (
            <div className="inline-form" key={team.id}>
              <label>
                Team code for {team.name}
                <input
                  className="code-field"
                  readOnly
                  value={code}
                  onFocus={(event) => event.target.select()}
                />
              </label>
              <Button
                kind="secondary"
                aria-label={`Copy code for ${team.name}`}
                onClick={() => void copy(code, team.name)}
              >
                <Copy size={16} /> Copy code
              </Button>
            </div>
          );
        })}
        <Notice tone="success" message={notice} />
        <Notice message={error} />
        <div className="dialog-actions">
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </Dialog>
  );
}

export function LiveAuction({
  room,
  send,
  busy,
  reconnecting,
  clockOffset,
  captainCodes,
}: CaptainAccessProps & { reconnecting: boolean; clockOffset: number }) {
  const [teamId, setTeamId] = useState('');
  const [confirm, setConfirm] = useState<{ lotKey: string; player: string; bid: Bid | null } | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const lot = room.current;
  if (!lot) return null;
  const { highest, outcome, nextBid } = lot;
  const leadingTeam = room.teams.find((team) => team.id === highest?.teamId);
  const myTeam = room.teams.find((team) => team.id === room.myTeamId);
  const chosen = room.teams.find((team) => team.id === teamId);
  const maxValidBid = myTeam && myTeam.maxBid >= nextBid
    ? nextBid + Math.floor((myTeam.maxBid - nextBid) / (room.increment ?? 1)) * (room.increment ?? 1)
    : 0;
  const paused = room.status === 'paused';
  const blocked = paused || reconnecting;
  const secondsLeft = lot.deadline ? Math.max(0, Math.ceil((Date.parse(lot.deadline) - (lot.pausedAt ? Date.parse(lot.pausedAt) : clock + clockOffset)) / 1000)) : null;
  const timeUp = secondsLeft === 0;

  async function settle() {
    if (!confirm) return;
    const { bid, lotKey } = confirm;
    await send(bid ? { type: 'sold', lotKey, bidNumber: bid.number } : { type: 'unsold', lotKey });
    setConfirm(null);
  }

  return (
    <>
      <div className="stage-grid">
        <div className="stack">
          <section className="live-card" aria-label="Current player">
            <div className="lot-meta">
              <span>
                <Radio size={16} /> Round {lot.round}
              </span>
              <span>
                Player {lot.number} of {lot.total}
              </span>
            </div>
            <p className="auction-timer" role="timer" aria-label="Bidding time remaining">
              {outcome ? 'Bidding closed' : paused ? 'Paused' : timeUp ? 'Time is up' : secondsLeft === null ? 'Bidding open' : `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')} remaining`}
            </p>
            <div className="lot-player">
              <div className="lot-avatar">
                <UserRound size={31} strokeWidth={1.6} />
              </div>
              <div>
                <p>Current player</p>
                <h2>{lot.player.name}</h2>
                <PlayerDetails player={lot.player} />
              </div>
            </div>
            <div className="lot-prices" aria-live="polite">
              <div>
                <span>{highest ? 'Highest bid' : 'Opening price'}</span>
                <strong>{formatMoney(highest?.amount ?? nextBid, room.unit)}</strong>
              </div>
              <div>
                <span>Leading team</span>
                <strong className="lead-team">{leadingTeam?.name ?? 'No bids yet'}</strong>
              </div>
            </div>
            <div className="lot-foot">
              <span>{outcome ? 'Player outcome' : 'Next valid bid'}</span>
              <strong>
                {outcome
                  ? outcome.status === 'sold'
                    ? `Sold to ${room.teams.find((team) => team.id === outcome.teamId)?.name}`
                    : 'Unsold'
                  : formatMoney(nextBid, room.unit)}
              </strong>
            </div>
          </section>
          {paused && <Notice tone="neutral" message="Bidding is paused. The admin can resume the auction." />}
          {!outcome && room.isAdmin && (
            <section className="panel panel-pad">
              <div className="panel-heading">
                <span className="feature-icon">
                  <Gavel size={21} />
                </span>
                <div>
                  <h2>Record an in-person bid</h2>
                  <p className="muted">Select the team that called the bid.</p>
                </div>
              </div>
              <form
                className="inline-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (chosen && !blocked && !timeUp)
                    void send({ type: 'bid', lotKey: lot.key, teamId, amount: nextBid });
                }}
              >
                <label>
                  Bidding team
                  <Select
                    aria-label="Bidding team"
                    value={teamId}
                    onChange={(event) => setTeamId(event.target.value)}
                    required
                  >
                    <option value="">Choose a team</option>
                    {room.teams.map((team) => (
                      <option value={team.id} key={team.id} disabled={team.maxBid < nextBid}>
                        {team.name}
                        {team.maxBid < nextBid ? ' · limit reached' : ''}
                      </option>
                    ))}
                  </Select>
                </label>
                <Button type="submit" busy={busy} disabled={blocked || timeUp || !chosen || chosen.maxBid < nextBid}>
                  Record {formatMoney(nextBid, room.unit)}
                </Button>
              </form>
            </section>
          )}
          {!outcome && myTeam && (
            <section className="panel panel-pad">
              <div className="panel-heading">
                <span className="feature-icon">
                  <Gavel size={21} />
                </span>
                <div>
                  <h2>Bid for {myTeam.name}</h2>
                  <p className="muted">{formatMoney(myTeam.remaining, room.unit)} available</p>
                  <p className="muted">Maximum bid for this player: {maxValidBid ? formatMoney(maxValidBid, room.unit) : 'No valid bid available'}</p>
                </div>
              </div>
              <Button
                disabled={blocked || timeUp || myTeam.maxBid < nextBid}
                busy={busy}
                onClick={() =>
                  void send({ type: 'bid', lotKey: lot.key, teamId: myTeam.id, amount: nextBid })
                }
              >
                Bid {formatMoney(nextBid, room.unit)}
              </Button>
              {myTeam.maxBid < nextBid && (
                <p className="form-hint">Your player limit or reserved budget prevents this bid.</p>
              )}
            </section>
          )}
          {room.isAdmin && (
            <section className="panel panel-pad outcome-panel">
              <div>
                <h2>{outcome ? 'Outcome confirmed' : 'Confirm player outcome'}</h2>
                <p className="muted">
                  {outcome
                    ? 'Advance when you are ready.'
                    : highest
                      ? 'Confirm the sale at the current highest bid.'
                      : 'You can mark this player unsold while there are no bids.'}
                </p>
              </div>
              <div className="actions">
                {outcome ? (
                  <Button
                    busy={busy}
                    disabled={blocked}
                    onClick={() => void send({ type: 'advance', lotKey: lot.key })}
                  >
                    {lot.number < lot.total ? 'Next player' : `Finish round ${lot.round}`}
                  </Button>
                ) : highest ? (
                  <Button
                    kind="success"
                    disabled={busy || blocked}
                    onClick={() => setConfirm({ lotKey: lot.key, player: lot.player.name, bid: highest })}
                  >
                    <Check size={18} /> Mark sold
                  </Button>
                ) : (
                  <Button
                    kind="secondary"
                    disabled={busy || blocked}
                    onClick={() => setConfirm({ lotKey: lot.key, player: lot.player.name, bid: null })}
                  >
                    Mark unsold
                  </Button>
                )}
              </div>
            </section>
          )}
          <CaptainPanel room={room} busy={busy} send={send} captainCodes={captainCodes} />
        </div>
        <div className="stack">
          <TeamBudgets room={room} />
          <section className="panel panel-pad">
            <div className="panel-heading">
              <span className="feature-icon">
                <History size={21} />
              </span>
              <h2>Recent bids</h2>
            </div>
            {lot.bids.length ? (
              <ol className="bid-list">
                {lot.bids.map((bid) => (
                  <li key={bid.number}>
                    <div>
                      <strong>{room.teams.find((team) => team.id === bid.teamId)?.name}</strong>
                      <small>{bid.via === 'admin' ? 'Recorded by admin' : 'Online captain'}</small>
                    </div>
                    <strong>{formatMoney(bid.amount, room.unit)}</strong>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">Accepted bids for this player will appear here.</p>
            )}
          </section>
        </div>
      </div>
      {confirm && (
        <Dialog
          title={confirm.bid ? 'Confirm sale' : 'Confirm unsold player'}
          onClose={() => {
            if (!busy) setConfirm(null);
          }}
        >
          <div className="stack">
            <p>
              {confirm.bid ? (
                <>
                  <strong>{confirm.player}</strong> will join{' '}
                  <strong>{room.teams.find((team) => team.id === confirm.bid?.teamId)?.name}</strong> for{' '}
                  <strong>{formatMoney(confirm.bid.amount, room.unit)}</strong>.
                </>
              ) : (
                <>
                  <strong>{confirm.player}</strong> will be marked unsold
                  {` and offered again in round ${lot.round + 1}`}.
                </>
              )}
            </p>
            <div className="dialog-actions">
              <Button kind="secondary" disabled={busy} onClick={() => setConfirm(null)}>
                Cancel
              </Button>
              <Button
                kind={confirm.bid ? 'success' : 'primary'}
                busy={busy}
                disabled={reconnecting}
                onClick={() => void settle()}
              >
                {confirm.bid ? 'Confirm sold' : 'Confirm unsold'}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function Results({ room, send, busy }: StageProps) {
  const [confirming, setConfirming] = useState(false);
  const published = room.status === 'published';
  const { results } = room;

  function download() {
    if (!results || !room.unit) return;
    const file = new Blob(['\uFEFF', resultsCsv(results.entries, room.teams, room.unit, room.maxPlayers ?? 0)], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'auctionly-results.csv';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!results)
    return (
      <section className="panel empty-state">
        <span className="feature-icon">
          <Trophy size={23} />
        </span>
        <h2>The admin is reviewing results</h2>
        <p>Published rosters and prices will appear in this room.</p>
      </section>
    );

  return (
    <>
      <div className="stack">
        <section className="panel panel-pad results-overview">
          <div className="panel-heading">
            <span className="feature-icon">
              <Trophy size={23} />
            </span>
            <div>
              <h2>{published ? 'Auction results' : 'Review final results'}</h2>
              <p className="muted">
                {results.entries.length - results.unsold.length} sold · {results.unsold.length} unsold ·{' '}
                {room.teams.length} teams
              </p>
            </div>
          </div>
          {published ? (
            <Button kind="secondary" onClick={download}>
              <Download size={18} /> Download CSV
            </Button>
          ) : (
            <Button onClick={() => setConfirming(true)}>
              <Check size={18} /> Publish results
            </Button>
          )}
        </section>
        <div className="results-grid">
          {room.teams.map((team) => {
            const roster = results.entries.filter(
              ({ outcome }) => outcome.status === 'sold' && outcome.teamId === team.id,
            );
            return (
              <section className="panel panel-pad roster" key={team.id}>
                <div className="panel-heading">
                  <span className="feature-icon">
                    <Users size={21} />
                  </span>
                  <div>
                    <h2>{team.name}</h2>
                    <p className="muted">
                      Captain {team.captain} · {roster.length} {roster.length === 1 ? 'player' : 'players'}
                    </p>
                  </div>
                </div>
                <dl className="summary-grid roster-budgets">
                  <div>
                    <dt>Starting budget</dt>
                    <dd>{formatMoney(team.budget, room.unit)}</dd>
                  </div>
                  <div>
                    <dt>Remaining</dt>
                    <dd>{formatMoney(team.remaining, room.unit)}</dd>
                  </div>
                </dl>
                {roster.length ? (
                  <ul className="bid-list">
                    {roster.map(({ player, outcome }) => (
                      <li key={player.id}>
                        <div><strong>{player.name}</strong><PlayerDetails player={player} /></div>
                        <strong>{outcome.status === 'sold' && formatMoney(outcome.price, room.unit)}</strong>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">This team finished without a player purchase.</p>
                )}
              </section>
            );
          })}
        </div>
        <section className="panel panel-pad">
          <h2>Unsold players</h2>
          {results.unsold.length ? (
            <ul className="unsold-list">
              {results.unsold.map(({ player }) => (
                <li key={player.id}>{player.name}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">Every player was sold.</p>
          )}
        </section>
      </div>
      {confirming && (
        <Dialog
          title="Publish final results"
          onClose={() => {
            if (!busy) setConfirming(false);
          }}
        >
          <div className="stack">
            <p>Anyone with room access will be able to see and download the results.</p>
            <div className="dialog-actions">
              <Button kind="secondary" disabled={busy} onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                busy={busy}
                onClick={async () => {
                  await send({ type: 'publish' });
                  setConfirming(false);
                }}
              >
                Confirm and publish
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
