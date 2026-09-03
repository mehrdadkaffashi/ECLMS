"""Durable local persistence for operator-managed LLM settings."""
from __future__ import annotations
import json
import os
import tempfile
from pathlib import Path
from typing import Any


def _path(settings: Any) -> Path:
  return Path(settings.storage_root) / '.llm-settings.json'


def load_llm_settings(settings: Any) -> None:
  try:
    values = json.loads(_path(settings).read_text(encoding='utf-8'))
  except (FileNotFoundError, OSError, json.JSONDecodeError):
    return
  if not isinstance(values, dict):
    return
  for name in ('llm_api_url', 'llm_api_key', 'llm_model', 'llm_timeout_seconds'):
    if name in values:
      setattr(settings, name, values[name])


def save_llm_settings(settings: Any) -> None:
  path = _path(settings)
  path.parent.mkdir(parents=True, exist_ok=True)
  payload = {name: getattr(settings, name) for name in ('llm_api_url', 'llm_api_key', 'llm_model', 'llm_timeout_seconds')}
  fd, temporary = tempfile.mkstemp(prefix='.llm-settings.', suffix='.tmp', dir=path.parent)
  try:
    if hasattr(os, 'fchmod'):
      os.fchmod(fd, 0o600)
    else:
      os.chmod(temporary, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as handle:
      json.dump(payload, handle, ensure_ascii=False)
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