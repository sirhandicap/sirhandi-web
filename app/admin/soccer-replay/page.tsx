import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { AdminSoccerReplay } from '@/components/AdminSoccerReplay';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AdminSoccerReplayPage() {
  const user = await getCurrentUser();
  if (!user || !user.isAdmin) {
    redirect('/');
  }
  return <AdminSoccerReplay />;
}
