"""Messaging infrastructure.

Phase 0 exposes a provider contract.  The in-memory implementation
bridges to the core EventBus; a durable broker may be added later.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import TYPE_CHECKING

if TYPE_CHECKING:
  from backend.core.events.event import Event


class MessageBroker(ABC):
  """Contract for message transport providers."""

  @abstractmethod
  async def publish(self, event: Event) -> None:
    raise NotImplementedError

  @abstractmethod
  async def connect(self) -> None:
    raise NotImplementedError

  @abstractmethod
  async def close(self) -> None:
    raise NotImplementedError

  async def pending(self, count: int = 100):
    """Yield messages presumably abandoned by a crashed consumer.

    Default delivers nothing so simple in-memory brokers need not implement
    crash recovery. ``listen`` is where new messages arrive.
    """
    return
    yield  # pragma: no cover - generator prologue
