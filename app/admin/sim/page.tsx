import { redirect } from 'next/navigation';
import { unstable_noStore as noStore } from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { AdminSimConsole } from '@/components/AdminSimConsole';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AdminSimPage() {
  noStore();
  const user = await getCurrentUser();
  if (!user?.isAdmin) {
    redirect('/');
  }
  return <AdminSimConsole />;
}
