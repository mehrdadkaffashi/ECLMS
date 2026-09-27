import { useApp } from '../context/AppContext';
import SystemHealthTab from '../components/SystemHealthTab';

export default function SystemPage() {
  const { headers } = useApp();
  return <SystemHealthTab headers={headers} />;
}