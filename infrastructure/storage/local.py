"""Local filesystem storage provider.

Stores document binaries on the local filesystem under a configurable
root directory.  Production deployments replace this with object storage
(S3-compatible, etc.) via the same StorageProvider contract.
"""

from __future__ import annotations

import asyncio
from pathlib import Path

from backend.config import get_settings
from backend.core.exceptions import StorageError
from infrastructure.storage.provider import StorageProvider


class LocalStorageProvider(StorageProvider):
  """Stores blobs as files under <root>/<key>.

  File I/O is blocking, so every operation runs through ``asyncio.to_thread``
  to keep the event loop free (roadmap item 8.8). The contract stored in
  ``provider.py`` is unchanged, so callers need no modification.
  """

  def __init__(self, root: str | None = None) -> None:
    self._root = Path(root or get_settings().storage_root).resolve()

  def _path(self, key: str) -> Path:
    candidate = (self._root / key).resolve()
    try:
      candidate.relative_to(self._root)
    except ValueError as exc:
      raise StorageError('Storage key escapes the configured storage root') from exc
    return candidate

  @staticmethod
  def _write(key: str, content: bytes, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)

  async def put(self, key: str, content: bytes, *, content_type: str | None = None) -> None:
    try:
      path = self._path(key)
      await asyncio.to_thread(self._write, key, content, path)
    except OSError as exc:
      raise StorageError(f'Failed to store blob: {key}') from exc

  async def get(self, key: str) -> bytes:
    try:
      return await asyncio.to_thread(self._path(key).read_bytes)
    except OSError as exc:
      raise StorageError(f'Failed to read blob: {key}') from exc

  async def delete(self, key: str) -> None:
    try:
      await asyncio.to_thread(self._path(key).unlink, missing_ok=True)
    except OSError as exc:
      raise StorageError(f'Failed to delete blob: {key}') from exc

  async def exists(self, key: str) -> bool:
    return await asyncio.to_thread(self._path(key).is_file)
