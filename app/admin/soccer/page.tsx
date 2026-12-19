import { redirect } from 'next/navigation';
import { unstable_noStore as noStore } from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { AdminSoccerPanel } from '@/components/AdminSoccerPanel';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AdminSoccerPage() {
  noStore();
  const user = await getCurrentUser();
  if (!user?.isAdmin) {
    redirect('/');
  }
  return <AdminSoccerPanel initialIsAdmin={true} />;
}
