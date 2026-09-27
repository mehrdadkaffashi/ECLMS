import { useApp } from '../context/AppContext';
import FinancesTab from '../components/FinancesTab';

export default function FinancesPage() {
  const { headers, contracts } = useApp();
  return <FinancesTab headers={headers} contracts={contracts} />;
}