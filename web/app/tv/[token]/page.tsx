import type { Metadata } from 'next';
import Tv from './Tv';
export const metadata: Metadata = { title: 'شاشة الانتظار — عيادتي', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export default async function TvPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <Tv token={token} />;
}
