"""Tests for the opt-in observability boundary."""

from types import SimpleNamespace


def test_tracing_is_disabled_without_explicit_configuration():
  from backend.core.observability import configure_tracing

  app = SimpleNamespace(state=SimpleNamespace())
  configure_tracing(app, SimpleNamespace(otel_enabled=False))
  assert not hasattr(app.state, 'otel_configured')
