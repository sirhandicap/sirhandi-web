import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { AdminSoccerAudit } from '@/components/AdminSoccerAudit';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AdminSoccerAuditPage() {
  const user = await getCurrentUser();
  if (!user || !user.isAdmin) {
    redirect('/');
  }
  return <AdminSoccerAudit />;
}
