import type { Command } from './contracts.ts';

export class RequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(suffix = '', command?: Command, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/auction${suffix}`, {
      cache: 'no-store',
      signal,
      ...(command
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) }
        : {}),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new RequestError('Connection lost. Check your connection and try again.', 0);
  }
  if (response.status === 204) return null as T;
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new RequestError(data.error ?? 'Auctionly could not complete the request.', response.status);
  return data as T;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}
