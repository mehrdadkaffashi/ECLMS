---
name: eclms-add-module
description: Use when adding a new bounded-context module to the ECLMS modular monolith (a new directory under backend/modules/), or when extending an existing module with a new aggregate, service, and routes. Covers the full six-layer checklist including registration, permissions, persistence, migration, tests, and documentation.
---

# ECLMS add a module

The repository has 13 modules and **47 empty scaffolding directories** — six
layers were created for every module whether used or not. Create only the layers
you populate. An empty `infrastructure/` directory inside a module is misleading:
no module owns its persistence; all 11 repositories live in
`infrastructure/database/repositories/`.

This replaces the empty `playbooks/How to Add a Module.md`.

## 1. Decide whether it is a module

A module is a bounded context with its own aggregate and lifecycle. If the
behaviour is a derived read over existing aggregates, it belongs in `reporting`
or `intelligence`, not a new module.

Documented-but-absent modules that may be what you actually want: Organization
Management, Search, Configuration & Administration (see
`docs/11_Functional_Requirements.md`).

## 2. Structure

Create only what you use:

```
backend/modules/<name>/
  __init__.py               # the Module subclass - always
  domain/<aggregate>.py     # entity + invariants, if it owns state
  application/<name>_service.py
  interfaces/routes.py
```

Do **not** create `models/`, `infrastructure/`, or `tests/` inside the module.
Models go in `infrastructure/database/models/`, repositories in
`infrastructure/database/repositories/`, tests in top-level `tests/`.

## 3. The Module subclass

```python
class ThingModule(Module):
  name = 'things'                     # must equal the route prefix - see below
  version = '0.1.0'
  dependencies = ('contracts',)       # every module whose service you resolve

  def initialize(self, container): ...
  def register_services(self, container):
    container.register_service('things.service', self._service)
  def register_routes(self, gateway):
    from backend.modules.things.interfaces.routes import router
    gateway.mount('things', router)   # same string as `name`
  def register_events(self, bus): ...
```

- **`name` must equal the mount prefix.** `add_health` keys off `name`, so a
  mismatch produces a dead health endpoint. `workflow`/`workflows` already has
  this defect.
- **Declare every dependency.** `integration` declares one and resolves four;
  the container's validation cannot catch a reordering breakage as a result.
- `register_service` **silently overwrites** on a duplicate key. Namespace keys as
  `<module>.<thing>`.

Register in `backend/modules/registry.py` in dependency order.

## 4. Domain layer

Entity subclasses `Entity` (identity-based equality, `id`, timestamps). Put
invariants in the entity, not the service:

```python
class Thing(Entity):
  TRANSITIONS = {'DRAFT': ('ACTIVE',), 'ACTIVE': ('CLOSED',)}

  def transition(self, new_state: str) -> None:
    if new_state not in self.TRANSITIONS.get(self.state, ()):
      raise StateTransitionError(f'Cannot move {self.state} -> {new_state}')
    self.state = new_state
```

Do not import `sqlalchemy` here. Do not import another module's domain.

## 5. Persistence

Model in `infrastructure/database/models/things.py`, exported from that package's
`__init__.py` (one model is currently missing from that export list). Repository
in `infrastructure/database/repositories/thing_repository.py`.

Every tenant-owned method takes `organization_id` as a **required positional**
parameter. Load `eclms-tenancy-check`.

Migration: load `eclms-migration-safety`.

## 6. Application service

```python
class ThingService:
  def __init__(self, repository: SqlThingRepository, event_bus: EventBus) -> None: ...

  async def create(self, *, organization_id: str, actor_id: str, **data) -> Thing:
    thing = Thing(organization_id=organization_id, **data)
    await self._repository.save(thing)
    await self._event_bus.publish(Event(
      event_type='thing.created',
      source_module='things',
      payload={'thing_id': thing.id},
      metadata={
        'entity_type': 'thing', 'entity_id': thing.id,
        'actor_id': actor_id, 'organization_id': organization_id,
      },
    ))
    return thing
```

`metadata` **must** carry `organization_id` — the audit store reads it to scope
the trail. Omitting it makes the event invisible to every tenant.

Annotate parameters and return types. Several existing services have none, which
is why the container seams are untyped.

Note: there is no request-scoped unit of work yet (roadmap item 8.1), so each
repository call is its own transaction and events publish outside them. Keep
multi-step use cases as short as you can until that lands.

## 7. Routes

Load `eclms-api-contract`. Summary: guard first, envelope, let `ECLMSError`
propagate for the correct status, clamp `limit`, literal paths before
parameterized siblings.

## 8. Permissions

Add to `PERMISSIONS` in `infrastructure/database/seed.py` and grant to the right
roles. `seed_roles_permissions` is idempotent and converges existing roles, so a
new code reaches deployed databases on next startup.

Adding a permission is an authorization-model change: note it in
`docs/08_Permission_Model.md`.

## 9. Events

If the module reacts to others, subscribe in `register_events`. Handler failures
are logged and swallowed — no retry, no dead-letter — so a handler must be
idempotent and must not be the only place a critical side effect happens.

Route new event types through `NotificationService.ROUTES` if users should be
told.

## 10. Tests

In top-level `tests/test_things.py`, minimum set:

- domain invariants (pure, no database)
- create/read through the API as an authenticated user
- unauthenticated → `UNAUTHORIZED`
- insufficient permission → `FORBIDDEN`
- **cross-tenant access → `NOT_FOUND`, and list does not leak**
- each state transition, valid and invalid

Coverage is a ratchet (`fail_under` in `pyproject.toml`). A new module that
lowers the number will fail CI.

## 11. Documentation

Same commit:

- `docs/15_Modules.md` — the module and its responsibility
- `docs/11_Functional_Requirements.md` — new `FR-NNNN` rows with status and
  evidence
- `docs/08_Permission_Model.md` — any new permission
- `PROJECT_STATE.md` and `SESSION_LOG.md`
- an ADR if you made a structural decision (Constitution Article XVII). Note that
  `MODULE_INTERFACE_SPECIFICATION.md:152` forbids module→module imports and 19
  already exist — if you add one, say so rather than letting it pass silently.

## Verify

```bash
ruff check backend infrastructure shared tests
pytest -q --cov
alembic upgrade head && alembic downgrade -1 && alembic upgrade head
```

Then confirm `/api/v1/<name>/health` responds and the routes appear in
`/openapi.json`.
