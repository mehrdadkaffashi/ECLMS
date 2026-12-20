import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Bell,
  Brain,
  Cpu,
  FileText,
  Plug,
  ScrollText,
  Shield,
  UserCog,
  Users,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import RolesPanel from './RolesPanel';
import UsersPanel from './UsersPanel';
import OffboardingPanel from './OffboardingPanel';
import WordTemplatesPanel from './WordTemplatesPanel';
import IntelligencePanel from './IntelligencePanel';
import SystemHealthPanel from './SystemHealthPanel';
import EditGovernancePanel from './EditGovernancePanel';
import ClausesPanel from './ClausesPanel';

type Section = 'overview' | 'roles' | 'governance' | 'clauses' | 'users' | 'offboarding' | 'templates' | 'intelligence' | 'system';

const card: React.CSSProperties = { background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '18px' };
const button: React.CSSProperties = { border: 'none', borderRadius: '7px', padding: '9px 12px', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px' };

const VALID_SECTIONS: Section[] = ['overview', 'roles', 'governance', 'clauses', 'users', 'offboarding', 'templates', 'intelligence', 'system'];

export default function AdminPage() {
  const { user, users, can, headers } = useApp();
  const navigate = useNavigate();
  const params = useParams();
  const { t } = useTranslation();
  const rawSection = params['*']?.split('/')[0] || 'overview';
  const section: Section = VALID_SECTIONS.includes(rawSection as Section) ? (rawSection as Section) : 'overview';
  const setSection = (next: Section) => {
    navigate(next === 'overview' ? '/admin' : `/admin/${next}`);
  };

  const sections: Array<{ id: Section; label: string; icon: typeof Shield }> = [
    { id: 'overview', label: t('page.admin.workspace.adminOverview'), icon: Shield },
    { id: 'roles', label: t('page.admin.workspace.rolesPermissions'), icon: Shield },
    { id: 'governance', label: 'Clause governance', icon: Shield },
    { id: 'clauses', label: 'Clause library', icon: FileText },
    { id: 'users', label: t('page.admin.workspace.userLifecycle'), icon: Users },
    { id: 'offboarding', label: t('page.admin.workspace.tenantOffboarding'), icon: Cpu },
    { id: 'templates', label: t('page.admin.workspace.wordTemplates'), icon: FileText },
    { id: 'intelligence', label: t('page.admin.workspace.intelligence'), icon: Brain },
    { id: 'system', label: t('page.admin.workspace.systemHealth'), icon: Cpu },
  ];

  const roles = user?.roles || [];

  return (
    <div>
      <section style={{ background: 'linear-gradient(135deg, #0f172a, #334155)', color: '#fff', borderRadius: '16px', padding: '26px 28px', marginBottom: '18px' }}>
        <div style={{ fontSize: '11px', letterSpacing: '.08em', textTransform: 'uppercase', opacity: .7, fontWeight: 700 }}>Administration</div>
        <h2 style={{ margin: '8px 0 6px', fontSize: '24px' }}>{t('page.admin.workspace.title')}</h2>
        <p style={{ margin: 0, color: '#cbd5e1', fontSize: '13px', maxWidth: '650px' }}>
          {t('page.admin.workspace.subtitle')}
        </p>
      </section>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '18px' }}>
        {sections.map(item => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '8px 13px',
                borderRadius: '999px',
                border: active ? '1px solid #c4b5fd' : '1px solid #e2e8f0',
                background: active ? '#f5f3ff' : '#fff',
                color: active ? '#6d28d9' : '#475569',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Icon size={14} /> {item.label}
            </button>
          );
        })}
      </div>

      {section === 'overview' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '14px', marginBottom: '18px' }}>
            <section style={card}>
              <Users size={20} color="#4f46e5" />
              <div style={{ color: '#64748b', fontSize: '12px', marginTop: '14px' }}>Organization users</div>
              <strong style={{ display: 'block', fontSize: '25px', marginTop: '3px' }}>{users.length}</strong>
              <button onClick={() => setSection('users')} style={{ ...button, marginTop: '13px', background: '#eef2ff', color: '#4338ca' }}>{t('page.admin.workspace.manageAccess')} <ArrowRight size={13} /></button>
            </section>
            <section style={card}>
              <Brain size={20} color="#7c3aed" />
              <div style={{ color: '#64748b', fontSize: '12px', marginTop: '14px' }}>AI review configuration</div>
              <strong style={{ display: 'block', fontSize: '16px', marginTop: '7px' }}>Workspace intelligence</strong>
              <button onClick={() => setSection('intelligence')} style={{ ...button, marginTop: '13px', background: '#f5f3ff', color: '#6d28d9' }}>{t('page.admin.workspace.openSettings')} <ArrowRight size={13} /></button>
            </section>
            <section style={card}>
              <Plug size={20} color="#0891b2" />
              <div style={{ color: '#64748b', fontSize: '12px', marginTop: '14px' }}>Data connections</div>
              <strong style={{ display: 'block', fontSize: '16px', marginTop: '7px' }}>ERP and accounting</strong>
              <button onClick={() => navigate('/integrations')} style={{ ...button, marginTop: '13px', background: '#ecfeff', color: '#0e7490' }}>Configure mappings <ArrowRight size={13} /></button>
            </section>
          </div>

          <section style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '20px', alignItems: 'start' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '15px' }}>Your administrative scope</h3>
                <p style={{ color: '#64748b', fontSize: '12px', margin: '5px 0 0' }}>{user?.full_name || 'Current user'} · organization {user?.organization_id || '—'}</p>
              </div>
              <Shield size={20} color="#64748b" />
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '18px' }}>
              {roles.length ? roles.map(role => (
                <span key={role} style={{ background: '#f1f5f9', color: '#334155', borderRadius: '999px', padding: '6px 10px', fontSize: '11px', fontWeight: 700 }}>{role}</span>
              )) : (
                <span style={{ background: '#f1f5f9', color: '#334155', borderRadius: '999px', padding: '6px 10px', fontSize: '11px', fontWeight: 700 }}>Authenticated administrator</span>
              )}
            </div>
          </section>

          <section style={{ ...card, marginTop: '18px' }}>
            <h3 style={{ margin: '0 0 12px', fontSize: '15px' }}>{t('page.admin.workspace.quickLinks')}</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
              {can('user.manage') && <QuickLink icon={ScrollText} label="Audit trail" hint={t('page.admin.workspace.auditTrail')} onClick={() => navigate('/audit')} />}
              {can('user.manage') && <QuickLink icon={Bell} label="Notifications" hint={t('page.admin.workspace.notifications')} onClick={() => navigate('/notifications')} />}
              {can('data.import') && <QuickLink icon={FileText} label="Data import" hint={t('page.admin.workspace.dataImport')} onClick={() => navigate('/imports')} />}
              {can('user.manage') && <QuickLink icon={UserCog} label={t('page.admin.workspace.systemHealth')} hint="Readiness and metrics" onClick={() => setSection('system')} />}
            </div>
          </section>
        </>
      )}

      {section === 'roles' && <RolesPanel headers={headers} />}
      {section === 'governance' && <EditGovernancePanel headers={headers} />}
      {section === 'clauses' && <ClausesPanel headers={headers} />}
      {section === 'users' && <UsersPanel headers={headers} />}
      {section === 'offboarding' && <OffboardingPanel headers={headers} organizationId={user?.organization_id} />}
      {section === 'templates' && <WordTemplatesPanel headers={headers} />}
      {section === 'intelligence' && <IntelligencePanel />}
      {section === 'system' && <SystemHealthPanel />}
    </div>
  );
}

function QuickLink({ icon: Icon, label, hint, onClick }: { icon: typeof Shield; label: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} style={{ display: 'flex', alignItems: 'center', gap: '10px', textAlign: 'left', padding: '12px', borderRadius: '10px', border: '1px solid #e2e8f0', background: '#f8fafc', cursor: 'pointer' }}>
      <Icon size={17} color="#7c3aed" />
      <span>
        <strong style={{ display: 'block', fontSize: '13px', color: '#0f172a' }}>{label}</strong>
        <span style={{ fontSize: '11px', color: '#64748b' }}>{hint}</span>
      </span>
    </button>
  );
}
