from __future__ import annotations

from sqlalchemy import select

from backend.core.utils import utc_now
from backend.modules.contracts.domain.review import ReviewAssignment, ReviewFeedback
from infrastructure.database.models.contract_reviews import ContractReviewAssignmentModel, ContractReviewFeedbackModel
from infrastructure.database.models.contracts import ContractModel
from infrastructure.database.session import get_session_factory


class SqlContractReviewRepository:
  async def get(self, feedback_id: str) -> dict | None:
    async with get_session_factory()() as session:
      row = await session.get(ContractReviewFeedbackModel, feedback_id)
      if row is None:
        return None
      return {
        'id': row.id, 'contract_id': row.contract_id, 'version_id': row.version_id,
        'status': row.status, 'kind': row.kind, 'body': row.body,
        'proposed_text': row.proposed_text, 'assignment_id': row.assignment_id,
      }

  async def save(self, item: ReviewFeedback) -> ReviewFeedback:
    async with get_session_factory()() as session:
      session.add(ContractReviewFeedbackModel(
        id=item.id, contract_id=item.contract_id, version_id=item.version_id,
        reviewer_id=item.reviewer_id, reviewer_role=item.reviewer_role,
        kind=item.kind, body=item.body, proposed_text=item.proposed_text,
        assignment_id=item.assignment_id,
        status=item.status, created_at=item.created_at,
      ))
      await session.commit()
    return item

  async def list_for_contract(self, contract_id: str) -> list[dict]:
    async with get_session_factory()() as session:
      rows = (await session.execute(select(ContractReviewFeedbackModel).where(
        ContractReviewFeedbackModel.contract_id == contract_id,
      ).order_by(ContractReviewFeedbackModel.created_at))).scalars().all()
      return [{
        'id': row.id, 'version_id': row.version_id, 'reviewer_id': row.reviewer_id,
        'reviewer_role': row.reviewer_role, 'kind': row.kind, 'body': row.body,
        'proposed_text': row.proposed_text, 'assignment_id': row.assignment_id,
        'status': row.status, 'created_at': row.created_at,
      } for row in rows]

  async def decide(self, feedback_id: str, status: str) -> bool:
    async with get_session_factory()() as session:
      row = await session.get(ContractReviewFeedbackModel, feedback_id)
      if row is None:
        return False
      row.status = status
      await session.commit()
      return True

  async def create_assignment(self, item: ReviewAssignment) -> ReviewAssignment:
    async with get_session_factory()() as session:
      session.add(ContractReviewAssignmentModel(
        id=item.id, contract_id=item.contract_id, version_id=item.version_id,
        reviewer_role=item.reviewer_role, assignee_id=item.assignee_id,
        status=item.status, sla_hours=item.sla_hours, due_at=item.due_at,
        submitted_at=item.submitted_at, organization_id=item.organization_id,
        created_at=item.created_at,
      ))
      await session.commit()
    return item

  async def list_assignments(self, contract_id: str) -> list[ReviewAssignment]:
    async with get_session_factory()() as session:
      rows = (await session.execute(select(ContractReviewAssignmentModel).where(
        ContractReviewAssignmentModel.contract_id == contract_id,
      ).order_by(ContractReviewAssignmentModel.created_at))).scalars().all()
      return [_assignment_to_domain(row) for row in rows]

  async def list_open_assignments(self, organization_id: str, reviewer_role: str | None = None) -> list[dict]:
    async with get_session_factory()() as session:
      stmt = (
        select(ContractReviewAssignmentModel, ContractModel)
        .join(ContractModel, ContractReviewAssignmentModel.contract_id == ContractModel.id)
        .where(
          ContractReviewAssignmentModel.organization_id == organization_id,
          ContractReviewAssignmentModel.status.in_(('OPEN', 'SUBMITTED')),
        )
        .order_by(ContractReviewAssignmentModel.due_at)
      )
      if reviewer_role:
        stmt = stmt.where(ContractReviewAssignmentModel.reviewer_role == reviewer_role)
      rows = (await session.execute(stmt)).all()
      return [{
        'id': assignment.id, 'contract_id': assignment.contract_id,
        'contract_title': contract.title, 'reference_number': contract.reference_number,
        'version_id': assignment.version_id, 'reviewer_role': assignment.reviewer_role,
        'assignee_id': assignment.assignee_id, 'status': assignment.status,
        'sla_hours': assignment.sla_hours, 'due_at': assignment.due_at,
        'submitted_at': assignment.submitted_at, 'created_at': assignment.created_at,
      } for assignment, contract in rows]

  async def get_assignment(self, assignment_id: str) -> ReviewAssignment | None:
    async with get_session_factory()() as session:
      row = await session.get(ContractReviewAssignmentModel, assignment_id)
      return _assignment_to_domain(row) if row else None

  async def submit_assignment(self, assignment_id: str) -> bool:
    async with get_session_factory()() as session:
      row = await session.get(ContractReviewAssignmentModel, assignment_id)
      if row is None:
        return False
      row.status = 'SUBMITTED'
      row.submitted_at = utc_now()
      await session.commit()
      return True

  async def cancel_stale_open_assignments(self, contract_id: str, current_version_id: str) -> int:
    """Cancel open assignments that target a superseded official version."""
    async with get_session_factory()() as session:
      stmt = select(ContractReviewAssignmentModel).where(
        ContractReviewAssignmentModel.contract_id == contract_id,
        ContractReviewAssignmentModel.status == 'OPEN',
        ContractReviewAssignmentModel.version_id != current_version_id,
      )
      rows = (await session.execute(stmt)).scalars().all()
      for row in rows:
        row.status = 'CANCELLED'
      await session.commit()
      return len(rows)


def _assignment_to_domain(row: ContractReviewAssignmentModel) -> ReviewAssignment:
  return ReviewAssignment(
    contract_id=row.contract_id,
    version_id=row.version_id,
    reviewer_role=row.reviewer_role,
    organization_id=row.organization_id,
    sla_hours=row.sla_hours,
    assignee_id=row.assignee_id,
    status=row.status,
    due_at=row.due_at,
    submitted_at=row.submitted_at,
    id=row.id,
    created_at=row.created_at,
  )
