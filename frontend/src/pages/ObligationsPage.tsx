import { useApp } from '../context/AppContext';
import ObligationsTab from '../components/ObligationsTab';

export default function ObligationsPage() {
  const { headers, contracts } = useApp();
  return <ObligationsTab headers={headers} contracts={contracts} />;
}