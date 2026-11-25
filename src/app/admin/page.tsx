import type { Metadata } from 'next';
import { Admin } from '@/components/admin';

export const metadata: Metadata = { title: 'My rooms' };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ create?: string }> }) {
  const query = await searchParams;
  return <Admin startCreate={query.create === '1'} />;
}
