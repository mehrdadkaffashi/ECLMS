"""Independent reviewer feedback and review assignments (Phase 6).

A review assignment gives each reviewer role an independent task against
the current official version.  Reviewers never edit the official version;
they submit feedback linked to their assignment and only the Contract
Manager merges accepted feedback into a new version.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from backend.core.utils import new_id, utc_now

REVIEW_ROLES = ('LEGAL', 'FINANCE')
DEFAULT_REVIEW_SLA_HOURS = {'LEGAL': 48, 'FINANCE': 24}


def _as_utc(value: datetime) -> datetime:
  return value.replace(tzinfo=UTC) if value.tzinfo is None else value


@dataclass
class ReviewFeedback:
  contract_id: str
  version_id: str
  reviewer_id: str
  reviewer_role: str
  kind: str
  body: str
  proposed_text: str | None = None
  assignment_id: str | None = None
  id: str = ''
  status: str = 'OPEN'
  created_at: object = None

  def __post_init__(self) -> None:
    self.id = self.id or new_id()
    self.created_at = self.created_at or utc_now()


@dataclass
class ReviewAssignment:
  contract_id: str
  version_id: str
  reviewer_role: str
  organization_id: str
  sla_hours: int
  assignee_id: str | None = None
  status: str = 'OPEN'
  due_at: datetime | None = None
  submitted_at: datetime | None = None
  id: str = ''
  created_at: object = None

  def __post_init__(self) -> None:
    self.id = self.id or new_id()
    self.created_at = self.created_at or utc_now()
    if self.due_at is None:
      self.due_at = utc_now() + timedelta(hours=self.sla_hours)

  def sla_state(self, now: datetime | None = None) -> str:
    """PENDING while open in SLA, OVERDUE past the deadline, else terminal.

    Round-tripped datetimes may be naive (SQLite) or aware (PostgreSQL);
    naive values are treated as UTC so comparisons stay valid.
    """
    if self.status == 'OPEN':
      reference = _as_utc(now or utc_now())
      return 'OVERDUE' if self.due_at and reference > _as_utc(self.due_at) else 'PENDING'
    return self.status
