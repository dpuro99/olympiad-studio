import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENT_REGISTRY } from '../src/components/events/registry.js';
import { GENERAL_TOOL_REGISTRY } from '../src/components/general/generalToolRegistry.js';
import {
  BASE_PATH,
  buildSiteRoutes,
  compilerHref,
  generalToolHref,
  moduleHref,
  routesOfKind,
  siteRouteProps
} from '../src/routing/siteRoutes.js';

const routes = buildSiteRoutes({
  eventRegistry: EVENT_REGISTRY,
  generalToolRegistry: GENERAL_TOOL_REGISTRY
});

test('every registered module and general tool gets one generated route', () => {
  for (const [eventId, event] of Object.entries(EVENT_REGISTRY)) {
    for (const module of event.modules || []) {
      const expected = module.id === `${eventId}-reference-compiler`
        ? compilerHref(eventId)
        : moduleHref(eventId, module.id);
      const matches = routes.filter((route) => route.path === expected);
      assert.equal(matches.length, 1, `${eventId}/${module.id} needs exactly one page at ${expected}`);
    }
  }
  for (const tool of Object.values(GENERAL_TOOL_REGISTRY)) {
    const expected = generalToolHref(tool.id);
    assert.equal(routes.filter((route) => route.path === expected).length, 1, `${tool.id} needs a page`);
  }
});

test('compiler modules use the canonical compiler URL, not an event URL', () => {
  const compilerRoutes = routesOfKind(routes, 'compiler');
  for (const route of compilerRoutes) {
    assert.equal(route.path, compilerHref(route.eventId));
    assert.equal(
      routes.some((candidate) => candidate.path === moduleHref(route.eventId, `${route.eventId}-reference-compiler`)),
      false,
      'compiler modules must not also generate an /events/... page'
    );
  }
});

test('generated route paths are unique and base-aware', () => {
  const paths = routes.map((route) => route.path);
  assert.equal(new Set(paths).size, paths.length, 'route paths must be unique');
  for (const path of paths) {
    assert.ok(path.startsWith(BASE_PATH), `${path} must live under ${BASE_PATH}`);
  }
});

test('route props are serializable island input', () => {
  for (const route of routes) {
    const props = siteRouteProps(route);
    assert.deepEqual(Object.keys(props).sort(), ['eventId', 'kind', 'moduleId', 'toolId'].filter((key) => key in props).sort());
    assert.deepEqual(JSON.parse(JSON.stringify(props)), props);
  }
});
