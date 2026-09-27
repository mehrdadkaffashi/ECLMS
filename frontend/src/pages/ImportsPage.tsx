import { useApp } from '../context/AppContext';
import DataImportTab from '../components/DataImportTab';

export default function ImportsPage() {
  const { headers, contracts } = useApp();
  return <DataImportTab headers={headers} contracts={contracts} />;
}