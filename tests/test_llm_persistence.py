"""Unit tests for LLM profile persistence (no DB needed).

These pin the multi-profile behavior that backs the Settings UI:
adding named endpoints, switching the active one, and guaranteeing keys are
never exposed by the store's read helpers (they only emit masked hints).
"""

from __future__ import annotations

import pytest

from backend.config.llm_persistence import (
  get_active_profile,
  get_profiles,
  load_llm_settings,
  save_llm_settings,
)
from backend.config.settings import get_settings


@pytest.fixture
def settings(tmp_path):
  get_settings.cache_clear()
  settings = get_settings()
  settings.storage_root = str(tmp_path)
  settings.ai_review_provider = 'rules'
  settings.llm_api_url = ''
  settings.llm_api_key = ''
  settings.llm_model = 'gpt-4o-mini'
  settings.llm_timeout_seconds = 30
  # Drop any cached profile state from a prior test.
  for attr in ('_llm_profiles', '_llm_active_profile'):
    if hasattr(settings, attr):
      delattr(settings, attr)
  yield settings
  get_settings.cache_clear()


def test_add_two_profiles_then_persist(settings):
  save_llm_settings(
    settings,
    profiles=[
      {'name': 'openai', 'llm_api_url': 'https://api.openai.com/v1', 'llm_api_key': 'sk-openai-1', 'llm_model': 'gpt-4o-mini', 'llm_timeout_seconds': 30},
      {'name': 'angellm', 'llm_api_url': 'https://angellm.example/v1', 'llm_api_key': 'sk-angel-2', 'llm_model': 'big-pickle', 'llm_timeout_seconds': 45},
    ],
    active_profile='openai',
  )
  assert get_active_profile(settings) == 'openai'
  profiles = get_profiles(settings)
  assert [p['name'] for p in profiles] == ['openai', 'angellm']
  # Keys must never be exposed by the read helpers.
  for profile in profiles:
    assert 'llm_api_key' not in profile
    assert profile['llm_api_key_set'] is True
    assert profile['llm_api_key_hint'].startswith('****')
  # Flat settings mirror the ACTIVE profile for provider construction.
  assert settings.llm_api_url == 'https://api.openai.com/v1'
  assert settings.llm_api_key == 'sk-openai-1'
  assert settings.llm_model == 'gpt-4o-mini'


def test_switch_active_keeps_all_profiles(settings):
  save_llm_settings(
    settings,
    profiles=[
      {'name': 'openai', 'llm_api_url': 'https://api.openai.com/v1', 'llm_api_key': 'sk-openai-1', 'llm_model': 'gpt-4o-mini'},
      {'name': 'angellm', 'llm_api_url': 'https://angellm.example/v1', 'llm_api_key': 'sk-angel-2', 'llm_model': 'big-pickle'},
    ],
    active_profile='openai',
  )
  # Switch only — no profiles payload.
  save_llm_settings(settings, active_profile='angellm')
  assert get_active_profile(settings) == 'angellm'
  assert [p['name'] for p in get_profiles(settings)] == ['openai', 'angellm']
  assert settings.llm_api_url == 'https://angellm.example/v1'
  assert settings.llm_api_key == 'sk-angel-2'
  assert settings.llm_model == 'big-pickle'
  # A switch to an unknown profile preserves the current active.
  save_llm_settings(settings, active_profile='nope')
  assert get_active_profile(settings) == 'angellm'
  assert [p['name'] for p in get_profiles(settings)] == ['openai', 'angellm']


def test_replace_one_profile_by_name(settings):
  save_llm_settings(
    settings,
    profiles=[{'name': 'openai', 'llm_api_url': 'https://api.openai.com/v1', 'llm_api_key': 'sk-old', 'llm_model': 'old-model'}],
    active_profile='openai',
  )
  # Update the same profile: blank key keeps the stored one.
  save_llm_settings(
    settings,
    profiles=[{'name': 'openai', 'llm_api_url': 'https://api.openai.com/v1', 'llm_api_key': 'sk-new', 'llm_model': 'new-model'}],
    active_profile='openai',
  )
  assert settings.llm_api_key == 'sk-new'
  assert settings.llm_model == 'new-model'


def test_load_from_disk_round_trip(settings):
  save_llm_settings(
    settings,
    profiles=[{'name': 'openai', 'llm_api_url': 'https://api.openai.com/v1', 'llm_api_key': 'sk-openai-1', 'llm_model': 'gpt-4o-mini'}],
    active_profile='openai',
  )
  # Fresh settings object pretending to be a restart.
  get_settings.cache_clear()
  fresh = get_settings()
  fresh.storage_root = settings.storage_root
  load_llm_settings(fresh)
  assert get_active_profile(fresh) == 'openai'
  assert fresh.llm_api_url == 'https://api.openai.com/v1'
  assert fresh.llm_api_key == 'sk-openai-1'
  assert [p['name'] for p in get_profiles(fresh)] == ['openai']
  # Secrets still masked via the read helpers.
  assert 'sk-openai-1' not in str(get_profiles(fresh))


def test_legacy_flat_save_is_single_profile(settings):
  settings.llm_api_url = 'https://legacy.example/v1'
  settings.llm_api_key = 'sk-legacy'
  settings.llm_model = 'legacy-model'
  save_llm_settings(settings)  # legacy shape: no profiles, no active
  profiles = get_profiles(settings)
  assert len(profiles) == 1
  assert settings.llm_api_url == 'https://legacy.example/v1'
  assert 'sk-legacy' not in str(profiles)