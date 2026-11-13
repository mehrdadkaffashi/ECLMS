"""Central exception handling (EXEC-006 section 5.1).

Maps ECLMS exceptions to structured error responses and provides a
catch-all for unexpected errors so the API never leaks raw exceptions.
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from backend.api.middleware.context import get_trace_id
from backend.api.responses import err
from backend.core.exceptions import ECLMSError

logger = logging.getLogger('eclms.api')


def _redacted_errors(exc: RequestValidationError) -> list[dict]:
  """Return validation errors with the ``input`` value stripped (PII redaction)."""
  redacted = []
  for item in exc.errors():
    if isinstance(item, dict):
      item = dict(item)
      item.pop('input', None)
      # Pydantic may place the original exception object in ``ctx`` (for
      # example a ValueError raised by a URL validator). Exception instances
      # are not JSON serializable and must never escape through the API error
      # envelope. The public type/location/message fields already identify
      # the validation failure without exposing implementation details.
      item.pop('ctx', None)
    redacted.append(item)
  return redacted


def register_exception_handlers(app: FastAPI) -> None:
  @app.exception_handler(ECLMSError)
  async def handle_eclms_error(request: Request, exc: ECLMSError):
    logger.warning(
      'Request failed: code=%s message=%s path=%s',
      exc.code,
      exc.message,
      request.url.path,
      extra={'event_type': 'error', 'source_module': 'api'},
    )
    return JSONResponse(
      status_code=exc.http_status,
      content=err(exc.code, exc.message, get_trace_id(), exc.details),
    )

  @app.exception_handler(RequestValidationError)
  async def handle_validation_error(request: Request, exc: RequestValidationError):
    # Redact the submitted input value from every error entry (roadmap item 9.5):
    # ``exc.errors()`` embeds the offending value, which is request PII (emails,
    # names, passwords) that must not be written to logs or returned.
    errors = _redacted_errors(exc)
    logger.warning('Request validation failed: %s', errors)
    return JSONResponse(
      status_code=422,
      content=err('VALIDATION_ERROR', 'Request validation failed', get_trace_id(), {'errors': errors}),
    )

  @app.exception_handler(Exception)
  async def handle_unexpected(request: Request, exc: Exception):
    # Keep the traceback for controlled diagnostics without copying arbitrary
    # exception text (which may contain credentials, SQL, or provider data)
    # into the normal operational message.
    logger.exception('Unhandled API error', extra={'path': request.url.path})
    return JSONResponse(
      status_code=500,
      content=err('INTERNAL_ERROR', 'An unexpected error occurred', get_trace_id()),
    )
