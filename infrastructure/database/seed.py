"""Development seed data (roles, permissions, default organization).

Production deployments must replace this with real provisioning.  The
admin account is assigned the ADMIN role which carries every permission.
"""

from __future__ import annotations

import json

from backend.core.utils import new_id, utc_now
from infrastructure.database.models.contracts import ContractModel, ContractVersionModel
from infrastructure.database.models.identity import (
  OrganizationModel,
  PermissionModel,
  RoleModel,
  RolePermissionModel,
  UserRoleModel,
)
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
}

ROLES = {
  'ADMIN': ('Full system access', set(PERMISSIONS)),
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
    },
  ),
  'LEGAL': (
    'Legal contract reviewer',
    {'contract.read', 'document.read', 'contract.review', 'intelligence.read'},
  ),
  'FINANCE': (
    'Financial contract reviewer',
    {'contract.read', 'document.read', 'contract.review', 'finance.read', 'intelligence.read'},
  ),
  'CONTRACT_ADVISOR': (
    'Read-only contract advisor',
    {'contract.read', 'document.read', 'reporting.read', 'intelligence.read'},
  ),
  'VIEWER': ('Read-only access', {'contract.read', 'document.read', 'obligation.read', 'finance.read', 'reporting.read', 'intelligence.read'}),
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
    ('DEMO-2026-001', 'Cloud Infrastructure Services Agreement', 'Northstar Cloud Services', 'ACTIVE', ['technology', 'strategic', 'active'], 'Cloud hosting, monitoring, backup, incident response, confidentiality, governing law, and service-level obligations.'),
    ('DEMO-2026-002', 'Office Renovation and Fit-out Contract', 'Aria Build Group', 'UNDER_REVIEW', ['construction', 'review', 'capital-project'], 'Renovation scope, milestones, acceptance criteria, performance security, delay damages, payment schedule, and variation control.'),
    ('DEMO-2026-003', 'Professional Advisory Services Contract', 'Caspian Advisory Partners', 'DRAFT', ['consulting', 'draft'], 'Advisory deliverables, review cycles, fees, intellectual property, confidentiality, liability, and termination provisions.'),
  )

  async with unit_of_work() as session:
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
        is_active=True, created_by=owner_id, created_at=now,
      ))
    await session.flush()
