import { useApp } from '../context/AppContext';
import ApprovalInbox from '../components/ApprovalInbox';

export default function ApprovalsPage() {
  const { headers, user, contracts, openContract } = useApp();
  return <ApprovalInbox headers={headers} user={user} contracts={contracts} onOpenContract={openContract} />;
}