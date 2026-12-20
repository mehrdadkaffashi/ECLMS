"""Development seed data (roles, permissions, default organization).

Production deployments must replace this with real provisioning.  The
admin account is assigned the ADMIN role which carries every permission.
"""

from __future__ import annotations

import json

from sqlalchemy import delete, select

from backend.core.utils import new_id, utc_now
from infrastructure.database.models.contract_reviews import ContractReviewAssignmentModel, ContractReviewFeedbackModel
from infrastructure.database.models.contracts import ContractModel, ContractVersionModel
from infrastructure.database.models.identity import (
  OrganizationModel,
  PermissionModel,
  RoleModel,
  RolePermissionModel,
  UserRoleModel,
)
from infrastructure.database.models.workflow import WorkflowHistoryModel, WorkflowInstanceModel, WorkflowStepModel
from infrastructure.database.session import unit_of_work

#: Static permission codes used by the application and RBAC middleware.
PERMISSIONS = {
  'contract.create': 'Create contracts',
  'contract.read': 'Read contracts',
  'contract.update': 'Update contracts',
  'contract.transition': 'Change contract lifecycle state',
  'contract.review': 'Submit legal or financial review feedback',
  'document.upload': 'Upload contract documents',
  'document.read': 'Read contract documents',
  'obligation.create': 'Create contractual obligations',
  'obligation.read': 'Read contractual obligations',
  'obligation.update': 'Complete or cancel obligations',
  'finance.create': 'Create financial commitments and payments',
  'finance.read': 'Read financial commitments and payments',
  'finance.update': 'Mark payments paid or cancel them',
  'reporting.read': 'Read analytics and reporting overviews',
  'intelligence.read': 'Run risk, clause, search, and alert analysis',
  'user.manage': 'Manage users and roles',
  'data.import': 'Import contracts, obligations and finances from CSV',
  'contract_request.create': 'Submit self-service contract requests',
  'contract_request.read': 'View contract requests',
  'contract_request.triage': 'Triage requests and launch linked contracts',
}

ROLES = {
  'ADMIN': ('Full system access', set(PERMISSIONS)),
  'EXECUTIVE_AUTHORITY': (
    'Executive approver and authorized signatory',
    {'contract.read', 'document.read', 'contract.review', 'intelligence.read', 'contract_request.read'},
  ),
  'CONTRACT_MANAGER': (
    'Manage contracts',
    {
      'contract.create',
      'contract.read',
      'contract.update',
      'contract.transition',
      'document.upload',
      'document.read',
      'obligation.create',
      'obligation.read',
      'obligation.update',
      'finance.create',
      'finance.read',
      'finance.update',
      'reporting.read',
      'intelligence.read',
      'data.import',
      'contract_request.create',
      'contract_request.read',
      'contract_request.triage',
    },
  ),
  'LEGAL': (
    'Legal contract reviewer',
    {'contract.read', 'document.read', 'contract.review', 'intelligence.read', 'contract_request.read'},
  ),
  'FINANCE': (
    'Financial contract reviewer',
    {'contract.read', 'document.read', 'contract.review', 'finance.read', 'intelligence.read', 'contract_request.read'},
  ),
  'CONTRACT_ADVISOR': (
    'Read-only contract advisor',
    {'contract.read', 'document.read', 'reporting.read', 'intelligence.read', 'contract_request.read'},
  ),
  'CONTRACT_REQUESTER': (
    'Self-service contract requester',
    {'contract_request.create', 'contract_request.read', 'document.read'},
  ),
  'TECHNICAL_REVIEWER': (
    'Technical contract reviewer',
    {'contract.read', 'document.read', 'contract.review', 'intelligence.read', 'contract_request.read'},
  ),
  'COMPLIANCE': (
    'Compliance officer',
    {'contract.read', 'document.read', 'contract.review', 'intelligence.read', 'reporting.read', 'contract_request.read'},
  ),
  'AUDITOR': (
    'Read-only compliance and audit reviewer',
    {'contract.read', 'document.read', 'obligation.read', 'finance.read', 'reporting.read', 'intelligence.read', 'contract_request.read'},
  ),
  'VIEWER': (
    'Read-only access',
    {'contract.read', 'document.read', 'obligation.read', 'finance.read', 'reporting.read', 'intelligence.read', 'contract_request.read'},
  ),
}


async def seed_roles_permissions() -> None:
  """Create/refresh default roles, permissions, and the default organization.

  Idempotent: existing roles are converged to the current permission
  definitions so newly added permission codes attach to existing roles.
  """
  async with unit_of_work() as session:
    org = await session.get(OrganizationModel, 'org-default')
    if org is None:
      session.add(
        OrganizationModel(
          id='org-default',
          name='Default Organization',
          org_type='default',
          status='active',
          created_at=utc_now(),
          updated_at=utc_now(),
        )
      )

    for code, description in PERMISSIONS.items():
      perm = await session.get(PermissionModel, code)
      if perm is None:
        session.add(PermissionModel(id=code, code=code, description=description))

    for name, (description, perms) in ROLES.items():
      role = await session.get(RoleModel, name)
      if role is None:
        role = RoleModel(
          id=name,
          name=name,
          description=description,
          created_at=utc_now(),
          updated_at=utc_now(),
        )
        session.add(role)
        await session.flush()
      for code in perms:
        link = await session.get(RolePermissionModel, (role.id, code))
        if link is None:
          session.add(RolePermissionModel(role_id=role.id, permission_id=code))

    await session.flush()


async def assign_role(user_id: str, role_name: str) -> None:
  """Assign a role to a user (idempotent)."""
  async with unit_of_work() as session:
    role = await session.get(RoleModel, role_name)
    if role is None:
      return
    link = UserRoleModel(user_id=user_id, role_id=role.id)
    session.add(link)
    await session.flush()


async def seed_demo_contracts(*, owner_id: str, organization_id: str = 'org-default') -> None:
  """Create a small, repeatable development portfolio for the UI.

  Demo data is deliberately limited to development bootstrap.  Production
  never calls this function because the bootstrap admin is disabled there.
  """
  demo_rows = (
    ('DEMO-ENT-001', 'Cloud Hosting and Cybersecurity Services', 'ParsNet Secure Cloud', 'DRAFT', ['technology', 'high-risk', 'legal-review'], 'Hosting, incident response, data residency, breach notification, audit rights, SLA credits, and cybersecurity controls.'),
    ('DEMO-ENT-002', 'Public Works Construction Agreement', 'Iran Build Consortium', 'SUBMITTED', ['construction', 'capital', 'finance-review'], 'Milestones, retention, performance bond, delay damages, variation orders, insurance, and acceptance testing.'),
    ('DEMO-ENT-003', 'Professional Legal Advisory Services', 'Rahpou Legal Advisors', 'UNDER_REVIEW', ['professional-services', 'legal'], 'Scope, deliverables, confidentiality, privilege, fees, conflicts, liability, and termination.'),
    ('DEMO-ENT-004', 'Enterprise Software License and Support', 'Sina Technology Group', 'UNDER_REVIEW', ['software', 'finance', 'renewal'], 'License metrics, support SLA, data processing, IP indemnity, renewal, price increase, and exit assistance.'),
    ('DEMO-ENT-005', 'Medical Equipment Procurement', 'Tosee Medical Supply', 'APPROVED', ['procurement', 'medical', 'approved'], 'Specifications, delivery, warranty, training, acceptance, penalties, compliance, and payment schedule.'),
    ('DEMO-ENT-006', 'Executive Office Lease', 'Tehran Commercial Properties', 'ACTIVE', ['real-estate', 'active', 'long-term'], 'Rent, deposit, maintenance, insurance, permitted use, renewal, termination, and dispute resolution.'),
    ('DEMO-ENT-007', 'Government Data Exchange Memorandum', 'National Digital Services Agency', 'REJECTED', ['government', 'returned', 'policy-conflict'], 'Data exchange, lawful basis, security, confidentiality, audit, public records, and termination.'),
    ('DEMO-ENT-008', 'International Consulting Framework', 'Caspian Advisory Partners', 'SUBMITTED', ['consulting', 'international', 'executive-signature'], 'Deliverables, sanctions screening, tax, currency, travel, IP ownership, confidentiality, and governing law.'),
    ('DEMO-ENT-009', 'Fleet Maintenance and Spare Parts', 'Alborz Fleet Services', 'EXPIRED', ['fleet', 'expired', 'renewal-needed'], 'Preventive maintenance, response times, parts availability, warranty, service credits, and renewal.'),
    ('DEMO-ENT-010', 'Office Renovation Change Order', 'Aria Build Group', 'DRAFT', ['construction', 'change-order', 'manager-owned'], 'Revised scope, price adjustment, schedule impact, approvals, site safety, and completion certificate.'),
    ('DEMO-SCOPE-001', 'Structured Enterprise Services Agreement (Scope Test)', 'ECLMS Demo Counterparty', 'DRAFT', ['demo', 'structured', 'scope-testing'], 'Structured demo contract for testing article and sub-article access scopes.'),
  )

  structured_scope_demo = [
    {'id': f'demo-scope-{index}', 'title': title, 'body': body, 'children': [
      {'id': f'demo-scope-{index}-{child_index}', 'title': child_title, 'body': child_body, 'children': [], 'notes': [], 'governance': governance}
      for child_index, (child_title, child_body, governance) in enumerate(children, start=1)
    ], 'notes': [], 'governance': governance}
    for index, (title, body, children, governance) in enumerate([
      ('Parties and Definitions', 'Identifies the parties and the terms used in this agreement.', [('Definitions', 'Key terms and interpretation rules.', {'classifications': ['LEGAL'], 'control_mode': 'PROPOSE_CHANGE'}), ('Representatives', 'Authorized representatives and notices.', {'classifications': ['LEGAL'], 'control_mode': 'PROPOSE_CHANGE'})], {'classifications': ['LEGAL'], 'control_mode': 'PROPOSE_CHANGE'}),
      ('Scope of Services', 'Describes the services, deliverables, and acceptance criteria.', [('Deliverables', 'The supplier shall provide the agreed deliverables.', {'classifications': ['OPERATIONAL'], 'control_mode': 'PROPOSE_CHANGE'}), ('Acceptance', 'Acceptance occurs after documented review.', {'classifications': ['OPERATIONAL'], 'control_mode': 'PROPOSE_CHANGE'})], {'classifications': ['OPERATIONAL'], 'control_mode': 'PROPOSE_CHANGE'}),
      ('Term and Renewal', 'Sets the initial term and renewal mechanics.', [('Initial Term', 'The initial term is twelve months.', {'classifications': ['LEGAL'], 'control_mode': 'PROPOSE_CHANGE'}), ('Renewal Notice', 'Renewal requires written notice.', {'classifications': ['COMMERCIAL'], 'control_mode': 'PROPOSE_CHANGE'})], {'classifications': ['LEGAL', 'COMMERCIAL'], 'control_mode': 'PROPOSE_CHANGE'}),
      ('Fees and Payment', 'Defines pricing, invoices, taxes, and payment timing.', [('Fees', 'Fees are stated in the order form.', {'classifications': ['FINANCE'], 'control_mode': 'PROPOSE_CHANGE'}), ('Payment Terms', 'Invoices are payable within thirty days.', {'classifications': ['FINANCE'], 'control_mode': 'PROPOSE_CHANGE'})], {'classifications': ['FINANCE'], 'control_mode': 'PROPOSE_CHANGE'}),
      ('Performance and Service Levels', 'Defines measurable performance obligations.', [('Service Levels', 'Service levels are measured monthly.', {'classifications': ['OPERATIONAL'], 'control_mode': 'PROPOSE_CHANGE'}), ('Service Credits', 'Service credits apply for material failures.', {'classifications': ['COMMERCIAL'], 'control_mode': 'PROPOSE_CHANGE'})], {'classifications': ['OPERATIONAL', 'COMMERCIAL'], 'control_mode': 'PROPOSE_CHANGE'}),
      ('Confidentiality', 'Protects confidential business information.', [('Permitted Use', 'Information may be used only for contract performance.', {'classifications': ['LEGAL', 'DATA_PROTECTION'], 'control_mode': 'PROPOSE_CHANGE'}), ('Exceptions', 'Public or independently developed information is excluded.', {'classifications': ['LEGAL'], 'control_mode': 'PROPOSE_CHANGE'})], {'classifications': ['LEGAL', 'DATA_PROTECTION'], 'control_mode': 'PROPOSE_CHANGE'}),
      ('Data Protection and Security', 'Sets data handling and security requirements.', [('Security Controls', 'Appropriate technical and organizational safeguards are required.', {'classifications': ['DATA_PROTECTION', 'COMPLIANCE'], 'control_mode': 'PROPOSE_CHANGE'}), ('Incident Notice', 'Material incidents must be notified promptly.', {'classifications': ['DATA_PROTECTION'], 'control_mode': 'PROPOSE_CHANGE'})], {'classifications': ['DATA_PROTECTION', 'COMPLIANCE'], 'control_mode': 'PROPOSE_CHANGE'}),
      ('Intellectual Property', 'Allocates ownership and license rights.', [('Background IP', 'Each party retains pre-existing intellectual property.', {'classifications': ['LEGAL'], 'control_mode': 'PROPOSE_CHANGE'}), ('Work Product', 'New work product is licensed as specified in the order form.', {'classifications': ['COMMERCIAL'], 'control_mode': 'PROPOSE_CHANGE'})], {'classifications': ['LEGAL', 'COMMERCIAL'], 'control_mode': 'PROPOSE_CHANGE'}),
      ('Liability and Insurance', 'Allocates risk, limits, and insurance obligations.', [('Liability Cap', 'Liability is subject to the agreed cap and exclusions.', {'classifications': ['LEGAL', 'RISK'], 'control_mode': 'PROPOSE_CHANGE'}), ('Insurance', 'Required insurance must remain in force.', {'classifications': ['RISK'], 'control_mode': 'PROPOSE_CHANGE'})], {'classifications': ['LEGAL', 'RISK'], 'control_mode': 'PROPOSE_CHANGE'}),
      ('Termination and Disputes', 'Defines termination rights and dispute resolution.', [('Termination Rights', 'Either party may terminate for material breach after notice.', {'classifications': ['LEGAL'], 'control_mode': 'PROPOSE_CHANGE'}), ('Governing Law', 'This agreement is governed by the applicable law stated in the order form.', {'classifications': ['LEGAL'], 'control_mode': 'PROPOSE_CHANGE'})], {'classifications': ['LEGAL'], 'control_mode': 'PROPOSE_CHANGE'}),
    ], start=1)
  ]

  async with unit_of_work() as session:
    old_ids = (await session.execute(ContractModel.__table__.select().with_only_columns(ContractModel.id).where(ContractModel.organization_id == organization_id, ContractModel.reference_number.like('DEMO-2026-%')))).scalars().all()
    if old_ids:
      workflow_ids = (await session.execute(select(WorkflowInstanceModel.id).where(WorkflowInstanceModel.contract_id.in_(old_ids)))).scalars().all()
      if workflow_ids:
        await session.execute(delete(WorkflowHistoryModel).where(WorkflowHistoryModel.instance_id.in_(workflow_ids)))
        await session.execute(delete(WorkflowStepModel).where(WorkflowStepModel.instance_id.in_(workflow_ids)))
        await session.execute(delete(WorkflowInstanceModel).where(WorkflowInstanceModel.id.in_(workflow_ids)))
      assignment_ids = (await session.execute(select(ContractReviewAssignmentModel.id).where(ContractReviewAssignmentModel.contract_id.in_(old_ids)))).scalars().all()
      if assignment_ids:
        await session.execute(delete(ContractReviewFeedbackModel).where(ContractReviewFeedbackModel.assignment_id.in_(assignment_ids)))
        await session.execute(delete(ContractReviewAssignmentModel).where(ContractReviewAssignmentModel.id.in_(assignment_ids)))
      await session.execute(delete(ContractVersionModel).where(ContractVersionModel.contract_id.in_(old_ids)))
      await session.execute(delete(ContractModel).where(ContractModel.id.in_(old_ids)))
    for reference_number, title, counterparty, state, tags, content in demo_rows:
      result = await session.execute(
        ContractModel.__table__.select().with_only_columns(ContractModel.id).where(
          ContractModel.organization_id == organization_id,
          ContractModel.reference_number == reference_number,
        )
      )
      if result.scalar_one_or_none() is not None:
        continue
      now = utc_now()
      contract_id = new_id()
      version_id = new_id()
      session.add(ContractModel(
        id=contract_id, title=title, reference_number=reference_number,
        counterparty=counterparty, tags_json=json.dumps(tags), state=state,
        organization_id=organization_id, owner_id=owner_id,
        current_version_id=version_id, effective_date=None, expiry_date=None,
        created_at=now, updated_at=now,
      ))
      session.add(ContractVersionModel(
        id=version_id, contract_id=contract_id, version_number=1,
        title=title, counterparty=counterparty, content=content,
        structure_json=json.dumps(structured_scope_demo) if reference_number == 'DEMO-SCOPE-001' else None,
        is_active=True, created_by=owner_id, created_at=now,
      ))
    await session.flush()
