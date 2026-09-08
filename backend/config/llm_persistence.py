"""Durable local persistence for operator-managed LLM settings.

The store holds one or more named LLM profiles plus the active selection.
This file lives at ``<storage_root>/.llm-settings.json`` which is gitignored
(``var/storage/.llm-settings.json`` in ``.gitignore``), so API keys are never
committed.  The active profile is also mirrored onto the flat
``settings.llm_api_url / llm_api_key / llm_model / llm_timeout_seconds``
attributes so the rest of the application (provider construction, admin
endpoint) keeps working unchanged.

File shape:
  {
    "active_profile": "openai",
    "profiles": [
      {
        "name": "openai",
        "llm_api_url": "https://api.openai.com/v1",
        "llm_api_key": "sk-...",
        "llm_model": "gpt-4o-mini",
        "llm_timeout_seconds": 30
      }
    ]
  }
"""
from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any

_PROFILE_FIELDS = ('llm_api_url', 'llm_api_key', 'llm_model', 'llm_timeout_seconds')


def _path(settings: Any) -> Path:
  return Path(settings.storage_root) / '.llm-settings.json'


def load_llm_settings(settings: Any) -> None:
  """Load persisted LLM settings and mirror the active profile onto settings.

  Order of preference when the file predates profiles (flat-style file):
  the flat keys are the single profile.  A ``profiles`` list wins otherwise.
  Never raises on a missing/corrupt store.
  """
  try:
    values = json.loads(_path(settings).read_text(encoding='utf-8'))
  except (FileNotFoundError, OSError, json.JSONDecodeError):
    return
  if not isinstance(values, dict):
    return
  profiles = values.get('profiles')
  if isinstance(profiles, list) and profiles:
    active = values.get('active_profile') or profiles[0].get('name')
    profile = _find_profile(profiles, active) or profiles[0]
    _apply_profile(settings, profile)
    _set_flat(settings, _flatten(profiles))
    settings._llm_profiles = profiles  # type: ignore[attr-defined]
    settings._llm_active_profile = profile.get('name')  # type: ignore[attr-defined]
    return
  # Legacy flat file: treat the flat keys as a single profile named "default".
  profile = {name: values.get(name) for name in _PROFILE_FIELDS}
  profile['name'] = 'default'
  profiles = [_clean_profile(profile)]
  _apply_profile(settings, profiles[0])
  settings._llm_profiles = profiles  # type: ignore[attr-defined]
  settings._llm_active_profile = 'default'  # type: ignore[attr-defined]


def get_profiles(settings: Any) -> list[dict[str, Any]]:
  """Return the persisted profiles without ever exposing keys, or an empty list."""
  profiles = getattr(settings, '_llm_profiles', None)
  if isinstance(profiles, list):
    return [_masked(p) for p in profiles]
  return []


def get_active_profile(settings: Any) -> str | None:
  return getattr(settings, '_llm_active_profile', None)


def get_profile_credentials(settings: Any, name: str | None) -> dict[str, Any] | None:
  """Return a stored profile WITH its secret, for server-side use only.

  Never serialize this to an API response: keys are write-only over HTTP
  and only masked hints leave the process.
  """
  profiles = getattr(settings, '_llm_profiles', None)
  if not isinstance(profiles, list):
    return None
  found = _find_profile(profiles, name)
  if found is None:
    return None
  return {
    'name': str(found.get('name') or ''),
    'llm_api_url': str(found.get('llm_api_url') or ''),
    'llm_api_key': str(found.get('llm_api_key') or ''),
    'llm_model': str(found.get('llm_model') or ''),
    'llm_timeout_seconds': int(found.get('llm_timeout_seconds') or 30),
  }


def save_llm_settings(settings: Any, profiles: list[dict[str, Any]] | None = None, active_profile: str | None = None) -> None:
  """Persist profiles (and optionally switch active) to the gitignored store.

  Three call shapes:
    save_llm_settings(settings)                         legacy flat → 1 profile
    save_llm_settings(settings, profiles=[...])         replace profile set
    save_llm_settings(settings, active_profile='name')  switch active, keep all
  Keys already stored for a matching profile name are preserved when a
  candidate leaves them blank (write-only semantics).  The active profile is
  mirrored onto the flat settings attributes.
  """
  existing = getattr(settings, '_llm_profiles', None) or []

  if profiles is None and active_profile is None:
    # Legacy flat-style call: reflect the flat attributes into one profile.
    legacy_name = getattr(settings, '_llm_active_profile', None) or 'default'
    flat = _flatten_to_profile(
      {
        'name': legacy_name,
        'llm_api_url': getattr(settings, 'llm_api_url', ''),
        'llm_api_key': getattr(settings, 'llm_api_key', ''),
        'llm_model': getattr(settings, 'llm_model', ''),
        'llm_timeout_seconds': getattr(settings, 'llm_timeout_seconds', 30),
      }
    )
    existing_match = _find_profile(existing, legacy_name)
    merged = [(_merge_profile(existing_match, flat) if existing_match else flat)]

  elif profiles is None:
    # Switch-only: keep every stored profile, just change which one is active.
    if not existing:
      existing = [_flatten_to_profile({
        'name': 'default',
        'llm_api_url': getattr(settings, 'llm_api_url', ''),
        'llm_api_key': getattr(settings, 'llm_api_key', ''),
        'llm_model': getattr(settings, 'llm_model', ''),
        'llm_timeout_seconds': getattr(settings, 'llm_timeout_seconds', 30),
      })]
    # Do NOT touch active_profile here: an unknown target must preserve the
    # current active (resolved by the fallback below).
    merged = existing[:]

  else:
    # Replace the profile set.
    merged_flat: list[dict[str, Any]] = []
    for candidate in profiles or []:
      name = str(candidate.get('name') or '').strip()
      if not name:
        continue
      previous = _find_profile(existing, name)
      merged_flat.append(_merge_profile(previous, _clean_profile(candidate)))
    if not merged_flat:
      merged_flat = [_flatten_to_profile({
        'name': 'default',
        'llm_api_url': getattr(settings, 'llm_api_url', ''),
        'llm_api_key': getattr(settings, 'llm_api_key', ''),
        'llm_model': getattr(settings, 'llm_model', ''),
        'llm_timeout_seconds': getattr(settings, 'llm_timeout_seconds', 30),
      })]
    merged = merged_flat

  active = (active_profile or getattr(settings, '_llm_active_profile', None) or merged[0].get('name'))
  if not _find_profile(merged, active):
    # The requested active profile does not exist: keep the CURRENT active if
    # it exists, otherwise fall back to the first profile.
    current = getattr(settings, '_llm_active_profile', None)
    active = current if _find_profile(merged, current) else merged[0].get('name')

  payload = {'active_profile': active, 'profiles': merged}
  path = _path(settings)
  path.parent.mkdir(parents=True, exist_ok=True)
  fd, temporary = tempfile.mkstemp(prefix='.llm-settings.', suffix='.tmp', dir=path.parent)
  try:
    if hasattr(os, 'fchmod'):
      os.fchmod(fd, 0o600)
    else:
      os.chmod(temporary, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as handle:
      json.dump(payload, handle, ensure_ascii=False, indent=2)
      handle.flush()
      os.fsync(handle.fileno())
    os.replace(temporary, path)
    try:
      os.chmod(path, 0o600)
    except OSError:
      pass
  except Exception:
    try:
      os.close(fd)
    except OSError:
      pass
    try:
      os.unlink(temporary)
    except OSError:
      pass
    raise

  # Reflect active profile onto the flat settings attributes.
  active_profile_obj = _find_profile(merged, active) or merged[0]
  _apply_profile(settings, active_profile_obj)
  settings._llm_profiles = merged  # type: ignore[attr-defined]
  settings._llm_active_profile = active  # type: ignore[attr-defined]


# --- helpers ---------------------------------------------------------------

def _find_profile(profiles: list[dict[str, Any]], name: str | None) -> dict[str, Any] | None:
  if not name:
    return None
  for profile in profiles:
    if str(profile.get('name') or '').strip() == str(name).strip():
      return profile
  return None


def _merge_profile(previous: dict[str, Any] | None, candidate: dict[str, Any]) -> dict[str, Any]:
  """Merge a candidate profile into a stored one, preserving the stored key
  when the candidate leaves it blank/absent (write-only semantics)."""
  prev = previous or {}
  return {
    'name': str(candidate.get('name') or prev.get('name') or 'default'),
    'llm_api_url': str(candidate.get('llm_api_url') if candidate.get('llm_api_url') is not None else prev.get('llm_api_url', '')),
    'llm_api_key': str(candidate.get('llm_api_key') or prev.get('llm_api_key', '')),
    'llm_model': str(candidate.get('llm_model') if candidate.get('llm_model') is not None else prev.get('llm_model', '')),
    'llm_timeout_seconds': int(candidate.get('llm_timeout_seconds') if candidate.get('llm_timeout_seconds') is not None else prev.get('llm_timeout_seconds', 30)),
  }


def _clean_profile(profile: dict[str, Any]) -> dict[str, Any]:
  return _flatten_to_profile(profile)


def _flatten_to_profile(profile: dict[str, Any]) -> dict[str, Any]:
  return {
    'name': str(profile.get('name') or '').strip(),
    'llm_api_url': str(profile.get('llm_api_url') or ''),
    'llm_api_key': str(profile.get('llm_api_key') or ''),
    'llm_model': str(profile.get('llm_model') or ''),
    'llm_timeout_seconds': int(profile.get('llm_timeout_seconds') or 30),
  }


def _apply_profile(settings: Any, profile: dict[str, Any]) -> None:
  for name in _PROFILE_FIELDS:
    if profile.get(name) is not None:
      setattr(settings, name, profile[name])


def _set_flat(settings: Any, profiles: list[dict[str, Any]]) -> None:
  """Backwards-compat: leave a flattened representation for old callers."""
  if profiles:
    merged = _find_profile(profiles, getattr(settings, '_llm_active_profile', None)) or profiles[0]
    # The active profile is already applied; nothing else to set.
    _ = merged


def _flatten(profiles: list[dict[str, Any]]) -> list[dict[str, Any]]:
  return [_masked(p) for p in profiles]


def _masked(profile: dict[str, Any]) -> dict[str, Any]:
  key = str(profile.get('llm_api_key') or '')
  hint = f'****{key[-4:]}' if key and len(key) > 4 else ('****' if key else None)
  return {
    'name': str(profile.get('name') or ''),
    'llm_api_url': str(profile.get('llm_api_url') or ''),
    'llm_api_key_set': bool(key),
    'llm_api_key_hint': hint,
    'llm_model': str(profile.get('llm_model') or ''),
    'llm_timeout_seconds': int(profile.get('llm_timeout_seconds') or 30),
  }