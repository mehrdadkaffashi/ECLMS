"""Optional OpenTelemetry tracing for the API process.

Tracing is disabled by default.  When enabled, spans are exported to the
configured OTLP HTTP endpoint; without an endpoint, local runs use the
console exporter so the feature can be verified without cloud infrastructure.
"""

from __future__ import annotations

from typing import Any


def configure_tracing(app: Any, settings: Any) -> None:
  """Instrument ``app`` once when tracing is explicitly enabled."""
  if not settings.otel_enabled or getattr(app.state, 'otel_configured', False):
    return

  from opentelemetry import trace
  from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
  from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
  from opentelemetry.sdk.resources import Resource
  from opentelemetry.sdk.trace import TracerProvider
  from opentelemetry.sdk.trace.export import BatchSpanProcessor, ConsoleSpanExporter
  from opentelemetry.sdk.trace.sampling import ParentBased, TraceIdRatioBased

  resource = Resource.create({'service.name': settings.otel_service_name, 'deployment.environment.name': settings.environment})
  provider = TracerProvider(
    resource=resource,
    sampler=ParentBased(TraceIdRatioBased(settings.otel_sample_rate)),
  )
  exporter = (
    OTLPSpanExporter(endpoint=settings.otel_exporter_endpoint)
    if settings.otel_exporter_endpoint
    else ConsoleSpanExporter()
  )
  provider.add_span_processor(BatchSpanProcessor(exporter))
  trace.set_tracer_provider(provider)
  FastAPIInstrumentor.instrument_app(app, excluded_urls='health,live,ready,metrics')
  app.state.otel_configured = True
