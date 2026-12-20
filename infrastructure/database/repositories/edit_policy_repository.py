from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import ClassVar

from sqlalchemy import select

from backend.core.utils import new_id
from infrastructure.database.models.edit_policy import ContractEditScopeModel, RoleEditPolicyModel
from infrastructure.database.models.identity import RoleModel, UserModel
from infrastructure.database.session import unit_of_work


class EditPolicyRepository:
  DEFAULTS: ClassVar[dict[str, dict]] = {
    'ADMIN': {'can_edit': True, 'areas': ['ALL'], 'can_publish': True},
    'CONTRACT_MANAGER': {'can_edit': True, 'areas': ['ALL'], 'can_publish': True},
    'LEGAL': {'can_edit': True, 'areas': ['LEGAL'], 'can_publish': False, 'allow_unclassified': False},
    'FINANCE': {'can_edit': True, 'areas': ['FINANCE'], 'can_publish': False, 'allow_unclassified': False},
  }

  async def effective_policy(self, *, contract_id: str, organization_id: str, user_id: str) -> dict:
    async with unit_of_work() as session:
      user = await session.get(UserModel, user_id)
      if user is None or user.organization_id != organization_id:
        return {'can_edit': False, 'areas': []}
      roles = list(user.roles or [])
      role_names = {role.name for role in roles}
      if 'ADMIN' in role_names:
        return self.DEFAULTS['ADMIN']
      role_policies = (await session.execute(select(RoleEditPolicyModel).where(RoleEditPolicyModel.organization_id == organization_id, RoleEditPolicyModel.role_id.in_([role.id for role in roles])))).scalars().all()
      from sqlalchemy import or_
      scopes = (await session.execute(select(ContractEditScopeModel).where(ContractEditScopeModel.contract_id == contract_id, ContractEditScopeModel.organization_id == organization_id, or_((ContractEditScopeModel.subject_type == 'USER') & (ContractEditScopeModel.subject_id == user_id), (ContractEditScopeModel.subject_type == 'ROLE') & ContractEditScopeModel.subject_id.in_([role.id for role in roles]))))).scalars().all()
      policies = [json.loads(item.policy_json) for item in role_policies] or [self.DEFAULTS[name] for name in role_names if name in self.DEFAULTS]
      allowed = {'can_edit': any(item.get('can_edit') for item in policies), 'areas': sorted({area for item in policies for area in item.get('areas', [])}), 'can_publish': any(item.get('can_publish') for item in policies)}
      for scope in scopes:
        allowed = {**allowed, **json.loads(scope.scope_json)}
      return allowed

  @staticmethod
  def changed_node_ids(before: list[dict] | None, after: list[dict]) -> set[str]:
    """Return node ids whose content, governance, or parent membership changed."""
    old: dict[str, tuple[dict, str | None]] = {}
    new: dict[str, tuple[dict, str | None]] = {}
    def collect(nodes: list[dict] | None, target: dict, parent: str | None = None) -> None:
      for index, node in enumerate(nodes or []):
        node_id = str(node.get('id') or f'{parent or "root"}:{index}')
        target[node_id] = ({key: value for key, value in node.items() if key not in {'number'}}, parent)
        collect(node.get('children') or [], target, node_id)
    collect(before, old)
    collect(after, new)
    changed = set(old) ^ set(new)
    for node_id in set(old) & set(new):
      if old[node_id] != new[node_id]:
        changed.add(node_id)
    return changed

  @staticmethod
  def allows_structure(
    policy: dict,
    structure: list[dict],
    changed_ids: set[str] | None = None,
    *,
    before: list[dict] | None = None,
  ) -> bool:
    """Return whether every changed node is explicitly governed for this policy.

    When ``before`` is supplied, existing nodes are checked against their prior
    authoritative governance so a non-publisher cannot unlock or reclassify a
    restricted article inside the same request.
    """
    if 'ALL' in policy.get('areas', []):
      return True
    allowed = {str(item).upper() for item in policy.get('areas', [])}
    if not allowed:
      return False
    permitted_ids = {str(item) for item in (policy.get('article_ids') or [])}
    prior_nodes: dict[str, dict] = {}
    if before:
      def index_prior(nodes: list[dict], parent: str | None = None) -> None:
        for idx, n in enumerate(nodes):
          nid = str(n.get('id') or f'{parent or "root"}:{idx}')
          prior_nodes[nid] = n
          index_prior(n.get('children') or [], nid)
      index_prior(before)

    def visit(nodes: list[dict], parent: str | None = None) -> bool:
      for index, node in enumerate(nodes):
        node_id = str(node.get('id') or f'{parent or "root"}:{index}')
        if changed_ids is not None and node_id not in changed_ids:
          if not visit(node.get('children') or [], node_id):
            return False
          continue
        if permitted_ids and node_id not in permitted_ids:
          return False
        authoritative = prior_nodes.get(node_id, node)
        governance = authoritative.get('governance') if isinstance(authoritative.get('governance'), dict) else {}
        classifications = {str(item).upper() for item in (governance.get('classifications') or [])}
        mode = str(governance.get('control_mode') or 'COMMENT_ONLY').upper()
        if not classifications or not (classifications & allowed) or mode not in {'PROPOSE_CHANGE', 'EDIT_REQUIRES_APPROVAL', 'EDIT_AND_PUBLISH'}:
          return False
        if node_id in prior_nodes and (node.get('governance') or {}) != (authoritative.get('governance') or {}):
          return False
        if not visit(node.get('children') or [], node_id):
          return False
      return True
    return visit(structure)

  @staticmethod
  def visible_structure(policy: dict, structure: list[dict]) -> list[dict]:
    """Return only articles visible under an explicit contract scope.

    Selected parents include their descendants.  When a child is selected,
    its unselected parent is retained as a heading so the document remains
    understandable without exposing the parent's body.
    """
    article_ids = {str(item) for item in (policy.get('article_ids') or [])}
    areas = {str(item).upper() for item in (policy.get('areas') or [])}
    restricted = bool(article_ids) or bool(areas - {'ALL'})
    if not restricted:
      return structure
    def visit(nodes: list[dict] | None, parent: str | None = None) -> list[dict]:
      result: list[dict] = []
      for index, node in enumerate(nodes or []):
        node_id = str(node.get('id') or f'{parent or "root"}:{index}')
        governance = node.get('governance') if isinstance(node.get('governance'), dict) else {}
        classifications = {str(item).upper() for item in (governance.get('classifications') or [])}
        selected = node_id in article_ids if article_ids else bool(classifications & areas)
        children = visit(node.get('children') or [], node_id)
        if selected:
          result.append({**node, 'children': node.get('children') or []})
        elif children:
          result.append({**node, 'body': '', 'notes': [], 'children': children})
      return result
    return visit(structure)

  @classmethod
  def visible_version(cls, policy: dict, version: dict) -> dict:
    structure = version.get('structure') or []
    if structure:
      visible = cls.visible_structure(policy, structure)
      return {**version, 'structure': visible, 'content': '' if not visible else version.get('content')}
    if policy.get('article_ids') or (policy.get('areas') and 'ALL' not in policy.get('areas', [])):
      return {**version, 'content': '', 'structure': []}
    return version
  async def list_role_policies(self, organization_id: str) -> list[dict]:
    async with unit_of_work() as session:
      rows = (await session.execute(select(RoleEditPolicyModel, RoleModel).join(RoleModel, RoleModel.id == RoleEditPolicyModel.role_id).where(RoleEditPolicyModel.organization_id == organization_id).order_by(RoleModel.name))).all()
      return [{'id': p.id, 'role_id': p.role_id, 'role': r.name, 'policy': json.loads(p.policy_json), 'updated_by': p.updated_by, 'updated_at': p.updated_at} for p, r in rows]

  async def upsert_role_policy(self, *, role_id: str, organization_id: str, policy: dict, updated_by: str) -> dict | None:
    async with unit_of_work() as session:
      role = await session.get(RoleModel, role_id)
      if role is None:
        return None
      row = (await session.execute(select(RoleEditPolicyModel).where(RoleEditPolicyModel.role_id == role_id, RoleEditPolicyModel.organization_id == organization_id))).scalars().first()
      now = datetime.now(UTC)
      if row is None:
        row = RoleEditPolicyModel(id=new_id(), role_id=role_id, organization_id=organization_id, policy_json=json.dumps(policy), updated_by=updated_by, updated_at=now)
        session.add(row)
      else:
        row.policy_json, row.updated_by, row.updated_at = json.dumps(policy), updated_by, now
      await session.flush()
      return {'id': row.id, 'role_id': role_id, 'role': role.name, 'policy': policy, 'updated_by': updated_by, 'updated_at': now}

  async def list_scopes(self, contract_id: str, organization_id: str) -> list[dict]:
    async with unit_of_work() as session:
      rows = (await session.execute(select(ContractEditScopeModel).where(ContractEditScopeModel.contract_id == contract_id, ContractEditScopeModel.organization_id == organization_id).order_by(ContractEditScopeModel.created_at))).scalars().all()
      return [{'id': r.id, 'contract_id': r.contract_id, 'subject_type': r.subject_type, 'subject_id': r.subject_id, 'scope': json.loads(r.scope_json), 'granted_by': r.granted_by, 'created_at': r.created_at} for r in rows]

  async def upsert_scope(self, *, contract_id: str, organization_id: str, subject_type: str, subject_id: str, scope: dict, granted_by: str) -> dict:
    async with unit_of_work() as session:
      row = (await session.execute(select(ContractEditScopeModel).where(ContractEditScopeModel.contract_id == contract_id, ContractEditScopeModel.organization_id == organization_id, ContractEditScopeModel.subject_type == subject_type, ContractEditScopeModel.subject_id == subject_id))).scalars().first()
      now = datetime.now(UTC)
      if row is None:
        row = ContractEditScopeModel(id=new_id(), contract_id=contract_id, organization_id=organization_id, subject_type=subject_type, subject_id=subject_id, scope_json=json.dumps(scope), granted_by=granted_by, created_at=now)
        session.add(row)
      else:
        row.scope_json, row.granted_by = json.dumps(scope), granted_by
      await session.flush()
      return {'id': row.id, 'contract_id': contract_id, 'subject_type': subject_type, 'subject_id': subject_id, 'scope': scope, 'granted_by': granted_by, 'created_at': row.created_at}
