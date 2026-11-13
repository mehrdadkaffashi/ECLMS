"""In-memory event bus.

Provides the internal publish/subscribe mechanism used by modules for
decoupled communication (EXEC-004 section 7.2).

## Transactional publishing

When a publish happens inside a unit of work, dispatch is deferred until that
transaction commits. Without this, a handler could act on state that is later
rolled back, or a successful commit could be followed by a lost publish -
`create_contract` used to emit `contract.created` from inside a sequence of
independent commits, before the contract was fully written.

The deferral hook is injected at bootstrap (``set_transaction_hooks``) so the
shared kernel stays free of infrastructure imports.
"""

from __future__ import annotations

import asyncio
import logging
from collections import defaultdict
from collections.abc import Awaitable, Callable

from backend.core.events.event import Event

logger = logging.getLogger('eclms.events')

Handler = Callable[[Event], Awaitable[None]]

#: Registers a coroutine to run after the current transaction commits, returning
#: False when there is no transaction to attach to. Injected at bootstrap.
DeferHook = Callable[[Callable[[], Awaitable[None]]], bool]

_defer: DeferHook | None = None


def set_transaction_hooks(defer: DeferHook | None) -> None:
  """Install the after-commit hook used to defer event dispatch."""
  global _defer
  _defer = defer


class EventBus:
  def __init__(self) -> None:
    self._handlers: dict[str, list[Handler]] = defaultdict(list)
    self._wildcard: list[Handler] = []

  def subscribe(self, event_type: str, handler: Handler) -> None:
    self._handlers[event_type].append(handler)

  def subscribe_all(self, handler: Handler) -> None:
    """Subscribe to every published event (used by the audit module)."""
    self._wildcard.append(handler)

  def unsubscribe(self, event_type: str, handler: Handler) -> None:
    if handler in self._handlers.get(event_type, []):
      self._handlers[event_type].remove(handler)

  async def publish(self, event: Event) -> None:
    """Dispatch now, or after the enclosing transaction commits."""
    if _defer is not None:

      async def _deferred() -> None:
        await self._dispatch(event)

      if _defer(_deferred):
        logger.debug('Deferred event %s until commit', event.event_type)
        return
    await self._dispatch(event)

  async def _dispatch(self, event: Event) -> bool:
    handlers = list(self._handlers.get(event.event_type, [])) + list(self._wildcard)
    if not handlers:
      logger.debug('No subscribers for event %s', event.event_type)
      return True
    logger.info('Publishing event %s (%d handler(s))', event.event_type, len(handlers))
    results = await asyncio.gather(*(h(event) for h in handlers), return_exceptions=True)
    for result in results:
      if isinstance(result, BaseException):
        logger.exception('Event handler failed for %s', event.event_type, exc_info=result)
    return not any(isinstance(result, BaseException) for result in results)
