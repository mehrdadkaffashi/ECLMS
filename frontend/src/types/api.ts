// Frontend types derived from backend route responses.
// Each interface mirrors the shape of the data returned by the
// corresponding FastAPI endpoint inside the `data` field of the
// standard { success, data, error } envelope.
// See backend/modules/*/interfaces/routes.py for the source of truth.

// Reporting

export interface ReportingContractOverview {
  total_contracts: number;
  by_state: Record<string, number>;
  active: number;
  avg_lifecycle_days: number;
}

export interface ReportingWorkflowOverview {
  total: number;
  total_workflows: number;
  by_status: Record<string, number>;
  active: number;
  running?: number;
  avg_step_days?: number;
  avg_completion_days: number;
}

export interface ReportingObligationOverview {
  total: number;
  total_obligations: number;
  by_status: Record<string, number>;
  open: number;
  overdue: number;
  overdue_count?: number;
  sla_compliance_rate?: number;
}

export interface ReportingFinanceOverview {
  total_commitments: number;
  total_payments: number;
  total_value: number;
  paid: number;
  paid_amount: number;
  active_exposure: number;
  overdue_amount: number;
  overdue_payments?: number;
  payment_completion_rate?: number;
  by_currency?: Record<string, { total_value: number; paid: number; active_exposure: number }>;
}

export interface ReportingOverview {
  contracts: ReportingContractOverview;
  workflows: ReportingWorkflowOverview;
  obligations: ReportingObligationOverview;
  finances: ReportingFinanceOverview;
  trends?: Array<{
    month: string;
    contracts_created: number;
    payments_scheduled: number;
    payments_paid: number;
    obligations_due: number;
  }>;
}

export interface ReportingTrendMonth {
  month: string;
  contracts_created: number;
  contracts_executed: number;
  payments_received: number;
  payments_due: number;
}

// Risk

export interface RiskFactor {
  category: 'EXPIRATION' | 'FINANCIAL' | 'OBLIGATION' | 'WORKFLOW_SLA';
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  score_impact: number;
  code: string;
  message: string;
  details: Record<string, unknown>;
}

export interface ContractRiskAssessment {
  entity_type: string;
  entity_id: string;
  overall_score: number;
  risk_level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  risk_factors: RiskFactor[];
  assessed_at: string;
}

export interface OrganizationRiskSummary {
  overall_score: number;
  risk_level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  contract_count: number;
  total_contracts_assessed?: number;
  high_risk_contracts: number;
  critical_risk_contracts: number;
  high_or_critical_risk_contracts?: number;
  average_portfolio_risk_score?: number;
  contracts: Array<{
    contract_id: string;
    title: string;
    overall_score: number;
    risk_level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  }>;
}

// Alerts

export interface AlertItem {
  alert_type: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  message: string;
  contract_id?: string;
  entity_id?: string;
  entity_type?: string;
  details: Record<string, unknown>;
}

// Clauses

export interface ExtractedClause {
  clause_type: string;
  title: string;
  text: string;
  risk_level: 'LOW' | 'MEDIUM' | 'HIGH';
  is_standard: boolean;
  analysis_notes: string;
  keywords_found: string[];
}

export interface ClauseAnalysisResult {
  contract_id: string;
  version_number: number | null;
  total_clauses: number;
  high_risk_clauses_count: number;
  missing_recommended_types: string[];
  clauses: ExtractedClause[];
  note: string;
}

// Search

export interface SearchHit {
  contract_id: string;
  title: string;
  reference_number: string;
  similarity_score: number;
  snippet?: string;
}

// Notifications

export interface NotificationItem {
  id: string;
  subject: string;
  body: string;
  channel: string;
  is_read: boolean;
  created_at?: string;
}

export interface NotificationListResponse {
  items: NotificationItem[];
  unread_count: number;
}

export interface WebhookSubscription {
  id: string;
  url: string;
  event_type: string;
  is_active?: boolean;
}

export interface WebhookDelivery {
  id: string;
  webhook_id: string;
  event_type: string;
  status: string;
  response_code?: number;
  delivered_at: string;
}

export interface WebhookDeliverySummary {
  total: number;
  failed: number;
  deliveries: WebhookDelivery[];
}

export interface EmailDelivery {
  id: string;
  notification_id: string;
  to: string;
  subject: string;
  status: string;
  delivered_at?: string;
  error?: string;
  recipient_email?: string;
  event_type?: string;
}

export interface EmailDeliverySummary {
  total: number;
  failed: number;
  sent: number;
  items: EmailDelivery[];
}

export interface SmsDelivery {
  id: string;
  notification_id: string;
  to: string;
  status: string;
  delivered_at?: string;
  error?: string;
  recipient_phone?: string;
  body?: string;
  event_type?: string;
}

export interface SmsDeliverySummary {
  total: number;
  failed: number;
  sent: number;
  items: SmsDelivery[];
}

// Guarantees Warning

export interface GuaranteeWarning {
  id: string;
  contract_id: string;
  guarantee_type: string;
  direction: string;
  serial_number: string;
  expires_on: string;
  warning: 'RELEASE_OVERDUE' | 'EXPIRY_SOON';
  created_at?: string;
}

// Workflow

export interface WorkflowStep {
  name: string;
  assigned_role: string;
  status: string;
  parallel_group_id?: string;
  delegated_to?: string;
  escalated_at?: string;
  decided_by?: string;
  comment?: string;
  started_at?: string;
  timeout_hours?: number;
  escalation_role?: string;
}

export interface Workflow {
  id: string;
  contract_id: string;
  definition_id: string;
  status: string;
  current_step?: string;
  current_step_role?: string;
  current_step_number?: number;
  steps: WorkflowStep[];
}

// Contract (used by DashboardTab)

export interface Contract {
  id: string;
  title: string;
  reference_number: string;
  counterparty: string;
  state: string;
  owner_id?: string;
  organization_id?: string;
  current_version_id?: string;
  created_at?: string;
  effective_date?: string | null;
  expiry_date?: string | null;
  tags?: string[];
}

// Template

export interface TemplateField {
  key: string;
  label: string;
  required?: boolean;
  visible_when?: Record<string, string>;
  field_type?: 'text' | 'number' | 'date' | 'select' | 'textarea';
  help_text?: string;
  placeholder?: string;
}

export interface ContractTemplate {
  key: string;
  name: string;
  contract_type: string;
  description: string;
  fields: TemplateField[];
  required_guarantees: string[];
}

export interface WorkflowHistoryItem {
  from_state: string;
  to_state: string;
  reason?: string;
  actor_id?: string;
}

// Audit

export interface AuditItem {
  id: string;
  event_type: string;
  source_module: string;
  actor_id?: string;
  entity_type?: string;
  entity_id?: string;
  created_at: string;
}

// Identity — users, roles, permissions

export interface User {
  id: string;
  username: string;
  email: string;
  full_name: string;
  organization_id: string;
  roles?: string[];
  is_active?: boolean;
}

export interface RoleDefinition {
  id: string;
  name: string;
  description?: string;
}

export interface PermissionDefinition {
  id: string;
  code: string;
  description?: string;
}

export interface RolesResponse {
  roles: RoleDefinition[];
  permissions: PermissionDefinition[];
}

export interface RolePermissionsResponse {
  role: string;
  permissions: string[];
  all_permissions: PermissionDefinition[];
}

export interface UserPermissionsResponse {
  user_id: string;
  overrides: string[];
  effective: string[];
  all_permissions: PermissionDefinition[];
}

// Word template (custom DOCX used during export)

export interface WordTemplate {
  id: string;
  name: string;
  contract_type: string;
  file_name: string;
  description?: string;
}

// Tenant offboarding

export interface OffboardingStatus {
  organization_id: string;
  offboarding_status: string;
  offboarded_at: string | null;
  offboarded_by: string | null;
  offboarding_reason: string | null;
  archive_export_path: string | null;
  archive_completed_at: string | null;
  purge_scheduled_at: string | null;
  purge_executed_at: string | null;
  legal_hold: boolean;
}

export type OffboardingAction = 'offboard' | 'archive-complete' | 'legal-hold' | 'purge';

// Self-service contract intake requests

export interface ContractRequest {
  id: string;
  organization_id: string;
  request_number: string;
  title: string;
  counterparty: string;
  department: string | null;
  contract_type: string;
  estimated_value: number | null;
  currency: string;
  desired_effective_date: string | null;
  desired_expiry_date: string | null;
  urgency: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT' | string;
  justification: string | null;
  status: 'SUBMITTED' | 'IN_TRIAGE' | 'CONVERTED' | 'RETURNED' | 'REJECTED' | string;
  requester_id: string;
  assigned_manager_id: string | null;
  linked_contract_id: string | null;
  triage_notes: string | null;
  attachment_name: string | null;
  has_attachment: boolean;
  created_at: string | null;
  updated_at: string | null;
}
