import type { Metadata } from 'next';
import { AuctionRoom } from '@/components/room';

export const metadata: Metadata = { title: 'Auction room', robots: { index: false, follow: false } };

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AuctionRoom key={id} id={id} />;
}
