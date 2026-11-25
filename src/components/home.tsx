'use client';

import { CircleDollarSign, ClipboardList, DoorOpen, Gavel, Layers3, Plus, Radio, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button, Dialog, Header, Notice } from './shared';

const links = [
  {
    icon: Radio,
    title: 'Bid together',
    description: 'Record bids called in person while remote captains bid from their devices.',
  },
  {
    icon: CircleDollarSign,
    title: 'Set team budgets',
    description: 'Give every team the same budget or set individual limits before the auction.',
  },
  {
    icon: ClipboardList,
    title: 'Share the results',
    description: 'Review final rosters, purchase prices, and unsold players, then export a CSV.',
  },
];

function AuctionExample() {
  return (
    <div className="hero-scene" aria-label="Example of the live auction display">
      <div className="scene-orbit orbit-a" />
      <div className="scene-orbit orbit-b" />
      <div className="scene-grid" />
      <div className="example-card">
        <div className="example-top">
          <span className="example-tag">
            <Radio size={14} /> Example auction
          </span>
          <span>Round 1</span>
        </div>
        <div className="example-player">
          <div className="example-avatar">
            <Users size={28} strokeWidth={1.7} />
          </div>
          <div>
            <span className="example-caption">Current player</span>
            <strong>Jordan Ellis</strong>
          </div>
        </div>
        <div className="example-prices">
          <div>
            <span className="example-caption">Highest bid</span>
            <strong>
              12.50 <small>Cr</small>
            </strong>
          </div>
          <div>
            <span className="example-caption">Leading team</span>
            <strong>
              <i /> Falcons
            </strong>
          </div>
        </div>
        <div className="example-bottom">
          <span>Next valid bid</span>
          <b>13 Cr</b>
        </div>
      </div>
    </div>
  );
}

export function Home() {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [invite, setInvite] = useState('');
  const [error, setError] = useState('');

  function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = invite
      .trim()
      .match(/(?:\/room\/|^)([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})(?=[/?#]|$)/i)?.[1];
    if (!value) {
      setError('Paste a valid Auctionly room link or room ID.');
      return;
    }
    router.push(`/room/${value.toLowerCase()}`);
  }

  return (
    <>
      <Header>
        <button className="button button-plain header-join" onClick={() => setJoining(true)}>
          <DoorOpen size={17} /> Join a room
        </button>
        <Link className="button button-secondary" href="/admin">
          <Layers3 size={17} /> My rooms
        </Link>
      </Header>
      <main className="shell home-main" id="main">
        <section className="hero">
          <div className="hero-copy">
            <h1>
              Run your next
              <br className="hero-break" /> player auction<span>.</span>
            </h1>
            <p>Build teams, set budgets, and bring everyone into one live auction, in person and online.</p>
            <div className="hero-actions">
              <Link className="button button-primary" href="/admin?create=1">
                <Plus size={20} /> Create an auction
              </Link>
              <Button kind="secondary" onClick={() => setJoining(true)}>
                <DoorOpen size={19} /> Join a room
              </Button>
            </div>
          </div>
          <AuctionExample />
        </section>
        <section className="feature-grid" aria-label="Auction features">
          {links.map(({ icon: Icon, title, description }) => (
            <article className="feature" key={title}>
              <span className="feature-icon">
                <Icon size={23} strokeWidth={1.9} />
              </span>
              <div>
                <h2>{title}</h2>
                <p>{description}</p>
              </div>
            </article>
          ))}
        </section>
      </main>
      <footer className="shell site-footer">
        <span>
          <Gavel size={16} /> Auctionly
        </span>
        <span>Live player auctions</span>
      </footer>
      {joining && (
        <Dialog
          title="Join an auction room"
          onClose={() => {
            setJoining(false);
            setError('');
          }}
        >
          <form className="stack" onSubmit={join}>
            <p className="muted">
              Paste the link shared by the room admin. Private rooms also require a room code.
            </p>
            <label>
              Room link or ID
              <input
                autoFocus
                value={invite}
                onChange={(event) => {
                  setInvite(event.target.value);
                  setError('');
                }}
                placeholder="Paste an Auctionly room link"
                required
              />
            </label>
            <Notice message={error} />
            <div className="dialog-actions">
              <Button type="submit">
                <DoorOpen size={18} /> Open room
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
