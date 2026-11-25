'use client';

import Link from 'next/link';
import { AlertCircle, ChevronDown, Gavel, LoaderCircle, X } from 'lucide-react';
import {
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import type { Status } from '@/lib/auction';

export function Brand() {
  return (
    <Link href="/" className="brand" aria-label="Auctionly home">
      <span className="brand-mark">
        <Gavel size={20} strokeWidth={2.3} />
      </span>
      <span>
        Auctionly<span className="brand-dot">.</span>
      </span>
    </Link>
  );
}

export function Header({ children }: { children?: ReactNode }) {
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Brand />
        <nav aria-label="Main navigation" className="header-actions">
          {children}
        </nav>
      </div>
    </header>
  );
}

export function Button({
  children,
  kind = 'primary',
  busy,
  className = '',
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: 'primary' | 'secondary' | 'plain' | 'danger' | 'success';
  busy?: boolean;
}) {
  return (
    <button
      {...props}
      className={`button button-${kind} ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy && <LoaderCircle className="spinner" aria-hidden="true" size={17} />}
      {children}
    </button>
  );
}

export function Select({ children, className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={`select-wrap ${className}`}>
      <select {...props}>{children}</select>
      <ChevronDown aria-hidden="true" size={17} />
    </span>
  );
}

export function Notice({
  message,
  tone = 'error',
}: {
  message?: string | null;
  tone?: 'error' | 'success' | 'neutral';
}) {
  return message ? (
    <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <AlertCircle size={17} aria-hidden="true" />
      <span>{message}</span>
    </div>
  ) : null;
}

const statusLabels: Record<Status, string> = {
  draft: 'Draft',
  lobby: 'Lobby',
  live: 'Live',
  paused: 'Paused',
  review: 'Final review',
  published: 'Results published',
};

export function StatusPill({ status }: { status: Status }) {
  return (
    <span className={`status-pill status-${status}`}>
      <span className="status-dot" aria-hidden="true" />
      {statusLabels[status]}
    </span>
  );
}

export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-header">
        <h2>{title}</h2>
        <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}>
          <X size={22} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Loading({ children = 'Loading Auctionly…' }: { children?: ReactNode }) {
  return (
    <div className="loading" role="status">
      <LoaderCircle className="spinner" size={21} aria-hidden="true" />
      {children}
    </div>
  );
}
