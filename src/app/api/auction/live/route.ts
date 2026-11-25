import type { NextRequest } from 'next/server';
import { canEnter } from '@/lib/auction';
import { uuid } from '@/lib/contracts';
import { readActor } from '@/lib/session';
import { localMode, store, supabaseClient } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('room');
  if (!id || !uuid.safeParse(id).success || localMode()) return new Response(null, { status: 404 });
  try {
    const actor = readActor(request);
    const record = actor && (await store().read(id));
    if (!record || !actor || !canEnter(record.room, actor)) return new Response(null, { status: 403 });
    const client = supabaseClient('live');
    const channel = client.channel(`auctionly:${id}`).on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'auctionly_room_revisions',
        filter: `room_id=eq.${id}`,
      },
      () => notify?.(),
    );
    let notify: (() => void) | undefined;
    let stop: (() => void) | undefined;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        const write = (content: string) => {
          if (!closed) controller.enqueue(encoder.encode(content));
        };
        const timer = setTimeout(() => stop?.(), 25_000);
        const heartbeat = setInterval(() => write(': keepalive\n\n'), 9_000);
        stop = () => {
          if (closed) return;
          closed = true;
          clearTimeout(timer);
          clearInterval(heartbeat);
          request.signal.removeEventListener('abort', stop!);
          void client.removeChannel(channel);
          try {
            controller.close();
          } catch {
            /* Browser already closed the stream. */
          }
        };
        request.signal.addEventListener('abort', stop, { once: true });
        write('retry: 3000\n\n');
        notify = () => write('event: room\ndata: refresh\n\n');
        channel.subscribe((status) => {
          if (status === 'SUBSCRIBED') notify?.();
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') stop?.();
        });
        if (request.signal.aborted) stop();
      },
      cancel() {
        stop?.();
      },
    });
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'private, no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
