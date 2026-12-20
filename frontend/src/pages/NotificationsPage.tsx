import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Mail, MessageSquare, RefreshCw, Webhook } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext';
import { api } from '../api';
import type {
  EmailDelivery,
  EmailDeliverySummary,
  NotificationItem,
  SmsDelivery,
  SmsDeliverySummary,
  WebhookDelivery,
  WebhookDeliverySummary,
  WebhookSubscription,
} from '../types/api';

export default function NotificationsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { headers, can, notifications, refreshNotifications } = useApp();
  const canManage = can('user.manage');

  const [webhooks, setWebhooks] = useState<WebhookSubscription[]>([]);
  const [webhookDeliveries, setWebhookDeliveries] = useState<Record<string, WebhookDeliverySummary>>({});
  const [emailDeliveries, setEmailDeliveries] = useState<EmailDeliverySummary | null>(null);
  const [smsDeliveries, setSmsDeliveries] = useState<SmsDeliverySummary | null>(null);
  const [whUrl, setWhUrl] = useState('');
  const [whEvent, setWhEvent] = useState('*');
  const [whSecret, setWhSecret] = useState('');

  const fetchWebhookDeliveries = useCallback(async (webhookId: string) => {
    try {
      const data = await api<{ total: number; failed: number; items: WebhookDelivery[] }>(`/api/v1/notifications/webhooks/${webhookId}/deliveries?limit=25`, {}, headers);
      setWebhookDeliveries(prev => ({ ...prev, [webhookId]: { total: data.total || 0, failed: data.failed || 0, deliveries: data.items || [] } }));
    } catch (e) {
      console.error(e);
    }
  }, [headers]);

  const fetchWebhooks = useCallback(async () => {
    if (!canManage) return;
    try {
      const data = await api<{ items: WebhookSubscription[] }>('/api/v1/notifications/webhooks', {}, headers);
      setWebhooks(data.items || []);
      for (const w of data.items || []) void fetchWebhookDeliveries(w.id);
    } catch (e) {
      console.error(e);
    }
  }, [canManage, fetchWebhookDeliveries, headers]);

  const fetchEmailDeliveries = useCallback(async () => {
    if (!canManage) return;
    try {
      const data = await api<{ total: number; failed: number; sent: number; items: EmailDelivery[] }>('/api/v1/notifications/email/deliveries?limit=25', {}, headers);
      setEmailDeliveries({ total: data.total || 0, failed: data.failed || 0, sent: data.sent || 0, items: data.items || [] });
    } catch (e) {
      console.error(e);
    }
  }, [canManage, headers]);

  const fetchSmsDeliveries = useCallback(async () => {
    if (!canManage) return;
    try {
      const data = await api<{ total: number; failed: number; sent: number; items: SmsDelivery[] }>('/api/v1/notifications/sms/deliveries?limit=25', {}, headers);
      setSmsDeliveries({ total: data.total || 0, failed: data.failed || 0, sent: data.sent || 0, items: data.items || [] });
    } catch (e) {
      console.error(e);
    }
  }, [canManage, headers]);

  useEffect(() => {
    if (!canManage) return;
    void fetchWebhooks();
    void fetchEmailDeliveries();
    void fetchSmsDeliveries();
  }, [canManage, fetchEmailDeliveries, fetchSmsDeliveries, fetchWebhooks]);

  const markNotificationRead = async (id: string) => {
    // Synthetic guarantee warning items are derived client-side and have no
    // notification row on the backend — open the Guarantees register instead.
    if (id.startsWith('guarantee-')) {
      navigate('/guarantees');
      return;
    }
    try {
      await api<unknown>(`/api/v1/notifications/${id}/read`, { method: 'POST' }, headers);
      await refreshNotifications();
    } catch (e) {
      console.error(e);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api<unknown>('/api/v1/notifications/read-all', { method: 'POST' }, headers);
      await refreshNotifications();
    } catch (e) {
      console.error(e);
    }
  };

  const handleSubscribeWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api<unknown>('/api/v1/notifications/webhooks', {
        method: 'POST',
        headers,
        body: JSON.stringify({ url: whUrl, event_type: whEvent, secret: whSecret }),
      }, headers);
      setWhUrl('');
      setWhSecret('');
      fetchWebhooks();
    } catch (e) {
      console.error(e);
    }
  };

  const unreadCount = notifications.filter(n => !n.is_read).length;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', margin: 0 }}>{t('page.notifications.title')}</h2>
        <button
          onClick={() => { refreshNotifications(); fetchWebhooks(); fetchEmailDeliveries(); fetchSmsDeliveries(); }}
          style={{ background: 'none', border: '1px solid #cbd5e1', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}
        >
          <RefreshCw size={14} /> {t('common.refresh')}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: '32px' }}>
        <div>
          <h3 style={{ fontSize: '15px', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Bell size={16} color="#7c3aed" /> {t('page.notifications.inAppNotifications')}
            {unreadCount > 0 && (
              <button
                onClick={handleMarkAllRead}
                style={{ marginLeft: 'auto', background: '#7c3aed', color: '#fff', border: 'none', padding: '4px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
              >
                {t('page.notifications.markAllRead')}
              </button>
            )}
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {notifications.length === 0 ? (
              <div style={{ background: '#fff', padding: '32px', textAlign: 'center', borderRadius: '10px', border: '1px solid #e2e8f0', color: '#94a3b8' }}>
                {t('page.notifications.noNotifications')}
              </div>
            ) : notifications.map((n: NotificationItem) => (
              <button
                key={n.id}
                type="button"
                onClick={() => markNotificationRead(n.id)}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  background: '#fff',
                  padding: '14px 16px',
                  borderRadius: '10px',
                  border: '1px solid #e2e8f0',
                  cursor: 'pointer',
                  opacity: n.is_read ? 0.6 : 1,
                  borderLeft: n.is_read ? '4px solid #e2e8f0' : '4px solid #7c3aed',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>{n.subject}</span>
                  <span style={{ fontSize: '11px', color: '#64748b', background: '#f1f5f9', padding: '2px 8px', borderRadius: '10px' }}>{n.channel}</span>
                </div>
                <div style={{ fontSize: '13px', color: '#475569' }}>{n.body}</div>
                {!n.is_read && <div style={{ marginTop: '6px', fontSize: '11px', color: '#7c3aed', fontWeight: 600 }}>{t('page.notifications.clickToMarkRead')}</div>}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div style={{ background: '#fff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '20px' }}>
            <h3 style={{ fontSize: '16px', margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Webhook size={18} color="#7c3aed" /> {t('page.notifications.subscribeWebhook')}
            </h3>
            <form onSubmit={handleSubscribeWebhook} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label htmlFor="whUrl" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('page.notifications.endpointUrl')}
                  <input id="whUrl" type="text" value={whUrl} onChange={e => setWhUrl(e.target.value)} required placeholder="https://your-system.com/hook" style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                </label>
              </div>
              <div>
                <label htmlFor="whEvent" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('page.notifications.eventType')}
                  <select id="whEvent" value={whEvent} onChange={e => setWhEvent(e.target.value)} style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', background: '#fff', marginTop: '4px' }}>
                    <option value="*">{t('page.notifications.allEvents')}</option>
                    <option value="contract.created">contract.created</option>
                    <option value="contract.state_changed">contract.state_changed</option>
                    <option value="workflow.started">workflow.started</option>
                    <option value="workflow.step_decided">workflow.step_decided</option>
                    <option value="workflow.paused">workflow.paused</option>
                    <option value="document.uploaded">document.uploaded</option>
                  </select>
                </label>
              </div>
              <div>
                <label htmlFor="whSecret" style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>{t('page.notifications.signingSecret')}
                  <input id="whSecret" type="password" value={whSecret} onChange={e => setWhSecret(e.target.value)} required placeholder={t('page.notifications.secretPlaceholder')} style={{ display: 'block', width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', marginTop: '4px' }} />
                </label>
              </div>
              <button type="submit" style={{ background: '#7c3aed', color: '#fff', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 600, fontSize: '14px', cursor: 'pointer' }}>
                {t('page.notifications.subscribe')}
              </button>
            </form>
          </div>

          <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
            <h3 style={{ fontSize: '15px', margin: '0 0 12px' }}>{t('page.notifications.activeWebhooks')}</h3>
            {webhooks.length === 0 ? (
              <div style={{ fontSize: '13px', color: '#94a3b8', textAlign: 'center', padding: '12px' }}>{t('page.notifications.noWebhooks')}</div>
            ) : webhooks.map(w => {
              const dlv = webhookDeliveries[w.id];
              return (
                <div key={w.id} style={{ padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '8px', fontSize: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <code style={{ background: '#f1f5f9', padding: '2px 6px', borderRadius: '4px' }}>{w.event_type}</code>
                    <span style={{ color: w.is_active === false ? '#94a3b8' : '#16a34a', fontWeight: 600 }}>{w.is_active === false ? t('notifications.inactive') : t('notifications.active')}</span>
                  </div>
                  <div style={{ color: '#475569', marginTop: '4px', wordBreak: 'break-all' }}>{w.url}</div>
                  {dlv && (
                    <div style={{ marginTop: '8px', display: 'flex', gap: '12px', fontSize: '12px', alignItems: 'center' }}>
                      <span style={{ color: '#64748b' }}>{t('page.notifications.deliveries')}: <strong>{dlv.total || 0}</strong></span>
                      <span style={{ color: (dlv.failed || 0) > 0 ? '#dc2626' : '#16a34a', fontWeight: 600 }}>{t('page.notifications.failed')}: {dlv.failed || 0}</span>
                      <button
                        onClick={() => fetchWebhookDeliveries(w.id)}
                        style={{ marginLeft: 'auto', background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer' }}
                      >
                        {t('page.notifications.refresh')}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
            <h3 style={{ fontSize: '15px', margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Mail size={16} color="#7c3aed" /> {t('page.notifications.emailDeliveries')}
            </h3>
            {!emailDeliveries ? (
              <div style={{ fontSize: '13px', color: '#94a3b8', textAlign: 'center', padding: '12px' }}>{t('page.notifications.noEmailDeliveries')}</div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: '16px', marginBottom: '12px', fontSize: '13px', alignItems: 'center' }}>
                  <span style={{ color: '#64748b' }}>{t('page.notifications.total')}: <strong>{emailDeliveries.total || 0}</strong></span>
                  <span style={{ color: (emailDeliveries.failed || 0) > 0 ? '#dc2626' : '#16a34a', fontWeight: 600 }}>{t('page.notifications.failed')}: {emailDeliveries.failed || 0}</span>
                  <span style={{ color: '#16a34a' }}>{t('page.notifications.sent')}: {emailDeliveries.sent || 0}</span>
                  <button onClick={fetchEmailDeliveries} style={{ marginLeft: 'auto', background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer' }}>
                    {t('page.notifications.refresh')}
                  </button>
                </div>
                {emailDeliveries.items?.length === 0 ? (
                  <div style={{ fontSize: '12px', color: '#94a3b8', textAlign: 'center', padding: '8px' }}>{t('page.notifications.noDeliveriesYet')}</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '260px', overflowY: 'auto' }}>
                    {emailDeliveries.items?.map((d: EmailDelivery) => (
                      <div key={d.id} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontWeight: 600, color: '#0f172a' }}>{d.subject}</span>
                          <span style={{ color: d.status === 'sent' ? '#16a34a' : '#dc2626', fontWeight: 600 }}>{d.status}</span>
                        </div>
                        <div style={{ color: '#475569', marginTop: '2px' }}>{d.recipient_email}</div>
                        <div style={{ color: '#94a3b8', marginTop: '2px' }}>{d.event_type}{d.error ? ` · ${d.error}` : ''}</div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div style={{ background: '#fff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0', marginTop: '20px' }}>
            <h3 style={{ fontSize: '15px', margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <MessageSquare size={16} color="#7c3aed" /> {t('page.notifications.smsDeliveries')}
            </h3>
            {!smsDeliveries ? (
              <div style={{ fontSize: '13px', color: '#94a3b8', textAlign: 'center', padding: '12px' }}>{t('page.notifications.noSmsDeliveries')}</div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: '16px', marginBottom: '12px', fontSize: '13px', alignItems: 'center' }}>
                  <span style={{ color: '#64748b' }}>{t('page.notifications.total')}: <strong>{smsDeliveries.total || 0}</strong></span>
                  <span style={{ color: (smsDeliveries.failed || 0) > 0 ? '#dc2626' : '#16a34a', fontWeight: 600 }}>{t('page.notifications.failed')}: {smsDeliveries.failed || 0}</span>
                  <span style={{ color: '#16a34a' }}>{t('page.notifications.sent')}: {smsDeliveries.sent || 0}</span>
                  <button onClick={fetchSmsDeliveries} style={{ marginLeft: 'auto', background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer' }}>
                    {t('page.notifications.refresh')}
                  </button>
                </div>
                {smsDeliveries.items?.length === 0 ? (
                  <div style={{ fontSize: '12px', color: '#94a3b8', textAlign: 'center', padding: '8px' }}>{t('page.notifications.noDeliveriesYet')}</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '260px', overflowY: 'auto' }}>
                    {smsDeliveries.items?.map((d: SmsDelivery) => (
                      <div key={d.id} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontWeight: 600, color: '#0f172a' }}>{d.recipient_phone}</span>
                          <span style={{ color: d.status === 'sent' ? '#16a34a' : '#dc2626', fontWeight: 600 }}>{d.status}</span>
                        </div>
                        <div style={{ color: '#475569', marginTop: '2px' }}>{d.body}</div>
                        <div style={{ color: '#94a3b8', marginTop: '2px' }}>{d.event_type}{d.error ? ` · ${d.error}` : ''}</div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}