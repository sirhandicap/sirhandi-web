import { isAuthorizedAdmin } from '@/lib/auth';
import { AdminPickHistory } from '@/components/AdminPickHistory';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AdminHistoryPage() {
  const auth = await isAuthorizedAdmin(null);
  return <AdminPickHistory initialAuthorized={auth.ok} />;
}
