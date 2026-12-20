"""Shared outbound URL validation helpers for SSRF defense-in-depth."""

from __future__ import annotations

import ipaddress
from urllib.parse import urlsplit

_METADATA_HOSTNAMES = frozenset({
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.internal',
  '169.254.169.254',
  'fd00:ec2::254',
})


def is_safe_outbound_url(url: str, *, allow_private: bool = False) -> bool:
  """Validate an outbound HTTP(S) destination against common SSRF vectors.

  Cloud instance metadata endpoints and link-local/unspecified addresses are
  always rejected.  When ``allow_private`` is False (webhooks, ERP, accounting,
  SMS), loopback, RFC1918 private, reserved, and ``.local``/``.localhost``
  hostnames are also rejected.  On-premise LLM providers (Ollama / vLLM) pass
  ``allow_private=True`` so private cluster endpoints continue to work.
  """
  if not url or not isinstance(url, str):
    return False
  parsed = urlsplit(url.strip())
  if parsed.scheme not in {'http', 'https'} or not parsed.hostname:
    return False
  hostname = parsed.hostname.rstrip('.').lower()
  if hostname in _METADATA_HOSTNAMES:
    return False
  if not allow_private and (
    hostname.endswith(('.localhost', '.local'))
    or hostname in {'localhost', 'localhost.localdomain'}
  ):
    return False
  try:
    address = ipaddress.ip_address(hostname)
  except ValueError:
    return True
  if address.is_link_local or address.is_unspecified or address.is_multicast:
    return False
  if allow_private:
    return True
  return not (address.is_private or address.is_loopback or address.is_reserved)
