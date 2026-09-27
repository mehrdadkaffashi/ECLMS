import { useApp } from '../context/AppContext';
import IntegrationsTab from '../components/IntegrationsTab';

export default function IntegrationsPage() {
  const { headers } = useApp();
  return <IntegrationsTab headers={headers} />;
}