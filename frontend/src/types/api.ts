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

export interface Workflow {
  id: string;
  contract_id: string;
  definition_id: string;
  status: string;
  current_step?: string;
  current_step_role?: string;
  steps: Array<{
    name: string;
    status: string;
    assigned_role: string;
  }>;
}

// Contract (used by DashboardTab)

export interface Contract {
  id: string;
  title: string;
  reference_number: string;
  counterparty: string;
  state: string;
}

// Template

export interface TemplateField {
  key: string;
  label: string;
}

export interface ContractTemplate {
  key: string;
  name: string;
  contract_type: string;
  description: string;
  fields: TemplateField[];
  required_guarantees: string[];
}
