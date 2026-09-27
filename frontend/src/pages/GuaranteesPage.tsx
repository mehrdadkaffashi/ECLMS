import { useApp } from '../context/AppContext';
import GuaranteesTab from '../components/GuaranteesTab';

export default function GuaranteesPage() {
  const { headers, contracts } = useApp();
  return <GuaranteesTab headers={headers} contracts={contracts} />;
}