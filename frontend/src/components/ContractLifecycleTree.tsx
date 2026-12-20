import { CheckCircle2, Circle, Clock, FileText, GitBranch, MessageSquare, PenTool, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { StatusBadge } from './ui';
import type { BadgeTone } from './ui';

export type WorkspaceTabKey = 'overview' | 'document' | 'review' | 'workflow' | 'signature' | 'post-award' | 'attachments';

interface Props {
  state: string;
  versionCount: number;
  feedbackOpenCount: number;
  feedbackTotalCount: number;
  workflowStatus?: string | null;
  signatureStatus?: string | null;
  obligationCount: number;
  documentCount: number;
  onSelectTab: (tab: WorkspaceTabKey) => void;
}

interface TreeNode {
  key: string;
  tab: WorkspaceTabKey;
  label: string;
  meta: string;
  status: 'done' | 'active' | 'pending';
  badgeTone: BadgeTone;
  badgeText: string;
  icon: typeof FileText;
}

/**
 * Per-Contract Lifecycle Tree (درخت پیگیری قرارداد — UX_FLOW_SPEC B1).
 * Connects every stage of a contract into one clickable navigation tree.
 */
export default function ContractLifecycleTree({
  state,
  versionCount,
  feedbackOpenCount,
  feedbackTotalCount,
  workflowStatus,
  signatureStatus,
  obligationCount,
  documentCount,
  onSelectTab,
}: Props) {
  const { t } = useTranslation();

  const isPostApproval = ['APPROVED', 'EXECUTED', 'ACTIVE'].includes(state);
  const isExecuted = ['EXECUTED', 'ACTIVE'].includes(state) || signatureStatus === 'SIGNED';

  const nodes: TreeNode[] = [
    {
      key: 'draft',
      tab: 'document',
      label: t('workspace.tree.draft'),
      meta: `${versionCount} v · ${documentCount} file(s)`,
      status: versionCount > 0 ? 'done' : 'active',
      badgeTone: versionCount > 0 ? 'success' : 'warning',
      badgeText: versionCount > 0 ? `v${versionCount}` : t('workspace.tree.pending'),
      icon: FileText,
    },
    {
      key: 'review',
      tab: 'review',
      label: t('workspace.tree.review'),
      meta: feedbackOpenCount > 0 ? `${feedbackOpenCount} open` : `${feedbackTotalCount} total`,
      status: feedbackOpenCount > 0 ? 'active' : feedbackTotalCount > 0 || isPostApproval ? 'done' : 'pending',
      badgeTone: feedbackOpenCount > 0 ? 'warning' : feedbackTotalCount > 0 || isPostApproval ? 'success' : 'neutral',
      badgeText: feedbackOpenCount > 0 ? `${feedbackOpenCount} open` : feedbackTotalCount > 0 ? t('workspace.tree.done') : t('workspace.tree.notStarted'),
      icon: MessageSquare,
    },
    {
      key: 'workflow',
      tab: 'workflow',
      label: t('workspace.tree.approval'),
      meta: workflowStatus || state,
      status: workflowStatus === 'APPROVED' || isPostApproval ? 'done' : workflowStatus === 'RUNNING' ? 'active' : workflowStatus === 'REJECTED' ? 'active' : 'pending',
      badgeTone: workflowStatus === 'APPROVED' || isPostApproval ? 'success' : workflowStatus === 'REJECTED' ? 'danger' : workflowStatus === 'RUNNING' ? 'info' : 'neutral',
      badgeText: workflowStatus || t('workspace.tree.notStarted'),
      icon: GitBranch,
    },
    {
      key: 'signature',
      tab: 'signature',
      label: t('workspace.tree.signature'),
      meta: signatureStatus || (isExecuted ? 'SIGNED' : '—'),
      status: isExecuted ? 'done' : signatureStatus ? 'active' : 'pending',
      badgeTone: isExecuted ? 'success' : signatureStatus ? 'info' : 'neutral',
      badgeText: signatureStatus || (isExecuted ? 'SIGNED' : t('workspace.tree.pending')),
      icon: PenTool,
    },
    {
      key: 'post-award',
      tab: 'post-award',
      label: t('workspace.tree.postAward'),
      meta: `${obligationCount} tracked`,
      status: obligationCount > 0 ? 'active' : isExecuted ? 'active' : 'pending',
      badgeTone: obligationCount > 0 ? 'accent' : isExecuted ? 'info' : 'neutral',
      badgeText: obligationCount > 0 ? `${obligationCount}` : t('workspace.tree.notStarted'),
      icon: ShieldCheck,
    },
  ];

  return (
    <div
      style={{
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-lg)',
        padding: '16px',
      }}
    >
      <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-text-strong)', marginBottom: '12px' }}>
        {t('workspace.tree.title')}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {nodes.map((node, index) => {
          const Icon = node.icon;
          const StatusIcon = node.status === 'done' ? CheckCircle2 : node.status === 'active' ? Clock : Circle;
          return (
            <button
              key={node.key}
              type="button"
              onClick={() => onSelectTab(node.tab)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                width: '100%',
                padding: '10px 12px',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--color-bg)',
                color: 'var(--color-text)',
                cursor: 'pointer',
                textAlign: 'start',
                position: 'relative',
              }}
            >
              <StatusIcon
                size={16}
                color={node.status === 'done' ? '#16a34a' : node.status === 'active' ? 'var(--color-accent)' : 'var(--color-text-subtle)'}
              />
              <span style={{ fontSize: '11px', color: 'var(--color-text-subtle)', fontWeight: 700, minWidth: '14px' }}>
                {index + 1}
              </span>
              <Icon size={15} color="var(--color-text-muted)" />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-strong)' }}>{node.label}</span>
                <span style={{ display: 'block', fontSize: '11px', color: 'var(--color-text-muted)' }}>{node.meta}</span>
              </span>
              <StatusBadge tone={node.badgeTone}>{node.badgeText}</StatusBadge>
            </button>
          );
        })}
      </div>
    </div>
  );
}
