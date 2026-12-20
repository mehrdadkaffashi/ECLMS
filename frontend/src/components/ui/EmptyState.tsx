import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="ui-empty">
      {icon}
      <div className="ui-empty__title">{title}</div>
      {description && <p className="ui-empty__desc">{description}</p>}
      {action}
    </div>
  );
}
