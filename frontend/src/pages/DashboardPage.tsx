import { useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import DashboardTab from '../components/DashboardTab';

export default function DashboardPage() {
  const navigate = useNavigate();
  const { reporting, reportingError, riskOverview, alerts, notifications, contracts, can, openContract } = useApp();
  return (
    <DashboardTab
      reporting={reporting}
      reportingError={reportingError}
      riskOverview={riskOverview}
      alerts={alerts}
      notifications={notifications}
      contracts={contracts}
      onNavigate={tab => navigate(`/${tab}`)}
      onOpenContract={openContract}
      canImport={can('data.import')}
      canIntegrate={can('user.manage')}
    />
  );
}