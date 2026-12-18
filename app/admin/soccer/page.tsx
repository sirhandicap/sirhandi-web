import { unstable_noStore as noStore } from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { AdminSoccerPanel } from '@/components/AdminSoccerPanel';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AdminSoccerPage() {
  noStore();
  const user = await getCurrentUser();
  return <AdminSoccerPanel initialIsAdmin={Boolean(user?.isAdmin)} />;
}
