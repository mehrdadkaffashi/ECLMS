"""Independent review assignments and reviewer feedback (Phase 6).

Legal and Finance review in parallel by default.  Reviewers never edit the
official contract version: each role receives an independent assignment
with an SLA deadline taken from the contract's template, and submits
comments, suggested text, or a rejection reason against it.  Only the
Contract Manager merges accepted feedback into a new official version.
"""

from __future__ import annotations

from backend.core.events import Event
from backend.core.exceptions import ConflictError, NotFoundError, ValidationError
from backend.core.utils import utc_now
from backend.modules.contracts.domain.review import (
  DEFAULT_REVIEW_SLA_HOURS,
  REVIEW_ROLES,
  ReviewAssignment,
  ReviewFeedback,
)
from backend.modules.contracts.domain.template import get_template
from infrastructure.database import unit_of_work


class ContractReviewService:
  def __init__(self, repository, contracts, event_bus=None) -> None:
    self._repository = repository
    self._contracts = contracts
    self._event_bus = event_bus

  async def send_for_review(self, *, contract_id, organization_id, actor_id, assignees: dict[str, str] | None = None) -> list[dict]:
    """Create parallel LEGAL and FINANCE assignments for the current version.

    SLA deadlines come from the contract's template when it was prepared
    from one; otherwise the default per-role SLAs apply.  The contract is
    moved onto the review track (DRAFT → SUBMITTED → UNDER_REVIEW).
    """
    contract = await self._contracts.get_contract(contract_id, organization_id=organization_id)
    unknown = sorted(set(assignees or {}) - set(REVIEW_ROLES))
    if unknown:
      raise ValidationError(f'Unknown reviewer roles: {", ".join(unknown)}')

    existing = await self._repository.list_assignments(contract_id, organization_id=organization_id)
    active = [item for item in existing if item.status == 'OPEN']
    if active:
      raise ConflictError('Contract already has open review assignments', details={'roles': [item.reviewer_role for item in active]})

    template = get_template(contract.template_key) if contract.template_key else None
    sla_hours = template.review_sla_hours if template else DEFAULT_REVIEW_SLA_HOURS

    # Both role assignments plus the two contract transitions are one unit:
    # a contract UNDER_REVIEW with only one of its parallel assignments created
    # would silently skip a reviewer.
    async with unit_of_work():
      if contract.state == 'DRAFT':
        await self._contracts.transition(contract_id, 'SUBMITTED', organization_id=organization_id)
        contract = await self._contracts.get_contract(contract_id, organization_id=organization_id)
      if contract.state == 'SUBMITTED':
        await self._contracts.transition(contract_id, 'UNDER_REVIEW', organization_id=organization_id)

      created = []
      for role in REVIEW_ROLES:
        if role not in sla_hours:
          continue
        assignment = ReviewAssignment(
          contract_id=contract.id,
          version_id=contract.current_version_id,
          reviewer_role=role,
          organization_id=organization_id,
          sla_hours=int(sla_hours[role]),
          assignee_id=(assignees or {}).get(role),
        )
        await self._repository.create_assignment(assignment)
        created.append(self._assignment_summary(assignment))

      if self._event_bus is not None:
        await self._event_bus.publish(
          Event(
            event_type='contract.review_requested',
            source_module='contracts',
            payload={
              'contract_id': contract.id,
              'reference_number': contract.reference_number,
              'roles': [item['reviewer_role'] for item in created],
              'due_at': max((item['due_at'] for item in created), default=None).isoformat() if created else None,
            },
            metadata={'entity_type': 'contract', 'entity_id': contract.id, 'actor_id': actor_id, 'organization_id': organization_id},
          )
        )
    return created

  async def list_assignments(self, contract_id, organization_id) -> list[dict]:
    await self._contracts.get_contract(contract_id, organization_id=organization_id)
    return [
      self._assignment_summary(item)
      for item in await self._repository.list_assignments(contract_id, organization_id=organization_id)
    ]

  async def review_queue(self, organization_id, reviewer_role: str | None = None) -> list[dict]:
    if reviewer_role is not None and reviewer_role not in REVIEW_ROLES:
      raise ValidationError(f'Reviewer role must be one of: {", ".join(REVIEW_ROLES)}')
    return await self._repository.list_open_assignments(organization_id, reviewer_role)

  async def assign(self, assignment_id: str, assignee_id: str, organization_id: str) -> bool:
    assignment = await self._repository.get_assignment(assignment_id)
    if assignment is None or assignment.organization_id != organization_id:
      raise NotFoundError('Review assignment not found')
    return await self._repository.assign(assignment_id, assignee_id)

  async def add_feedback(self, *, contract_id, version_id, reviewer_id, reviewer_role, kind, body, proposed_text, organization_id, assignment_id=None):
    contract = await self._contracts.get_contract(contract_id, organization_id=organization_id)
    if contract.current_version_id != version_id:
      raise ValidationError('Feedback must target the current official version')
    if kind not in {'COMMENT', 'SUGGESTION', 'REJECTION'}:
      raise ValidationError('Unsupported feedback kind')
    if kind in {'SUGGESTION', 'REJECTION'} and not body.strip():
      raise ValidationError('Feedback reason is required')

    assignment = None
    if assignment_id is not None:
      assignment = await self._repository.get_assignment(assignment_id)
      if assignment is None:
        raise NotFoundError(f'Review assignment not found: {assignment_id}')
      if assignment.contract_id != contract_id or assignment.organization_id != organization_id:
        raise NotFoundError(f'Review assignment not found: {assignment_id}')
      if assignment.reviewer_role != reviewer_role:
        raise ValidationError('Feedback role does not match the review assignment')
      if assignment.status == 'CANCELLED':
        raise ValidationError('The review assignment was cancelled')

    saved = await self._repository.save(ReviewFeedback(
      contract_id, version_id, reviewer_id, reviewer_role, kind, body, proposed_text, assignment_id=assignment_id,
    ), organization_id=organization_id)
    if assignment is not None and assignment.status == 'OPEN':
      await self._repository.submit_assignment(assignment_id)
    return saved

  async def list_feedback(self, contract_id, organization_id):
    await self._contracts.get_contract(contract_id, organization_id=organization_id)
    return await self._repository.list_for_contract(contract_id, organization_id=organization_id)

  async def decide(self, feedback_id, status, organization_id):
    """Accept or reject reviewer feedback within the caller's tenant.

    The feedback row is resolved through its contract so a caller can never
    decide on another organization's feedback (ADR-007).
    """
    if status not in {'ACCEPTED', 'REJECTED'}:
      raise ValidationError('Decision must be ACCEPTED or REJECTED')
    feedback = await self._repository.get(feedback_id, organization_id=organization_id)
    if feedback is None:
      raise NotFoundError(f'Feedback not found: {feedback_id}')
    # Raises NotFoundError when the contract belongs to another tenant.
    await self._contracts.get_contract(feedback['contract_id'], organization_id=organization_id)
    if not await self._repository.decide(feedback_id, status, organization_id=organization_id):
      raise NotFoundError(f'Feedback not found: {feedback_id}')

  async def merge(self, *, contract_id, feedback_id, new_content, organization_id):
    feedback = await self._repository.get(feedback_id, organization_id=organization_id)
    if feedback is None or feedback['contract_id'] != contract_id:
      raise NotFoundError(f'Feedback not found: {feedback_id}')
    if feedback['status'] != 'OPEN':
      raise ValidationError('Only open feedback can be merged')
    contract = await self._contracts.get_contract(contract_id, organization_id=organization_id)
    if feedback['version_id'] != contract.current_version_id:
      raise ValidationError('Feedback targets an outdated version')
    # New version, feedback closure, and stale-assignment cancellation are one
    # unit: accepted feedback with no resulting version, or a superseded
    # assignment still open, are both invalid outcomes.
    async with unit_of_work():
      updated = await self._contracts.update_contract(
        contract_id, content=new_content, structure=[], organization_id=organization_id,
      )
      await self._repository.decide(feedback_id, 'ACCEPTED', organization_id=organization_id)
      # A new official version supersedes the reviewed one; any parallel
      # assignments still open against it are cancelled and must be re-issued.
      await self._repository.cancel_stale_open_assignments(contract_id, updated.current_version_id)
    return updated

  @staticmethod
  def _assignment_summary(item: ReviewAssignment) -> dict:
    return {
      'id': item.id,
      'contract_id': item.contract_id,
      'version_id': item.version_id,
      'reviewer_role': item.reviewer_role,
      'assignee_id': item.assignee_id,
      'status': item.status,
      'sla_hours': item.sla_hours,
      'due_at': item.due_at,
      'submitted_at': item.submitted_at,
      'sla_state': item.sla_state(utc_now()),
    }
