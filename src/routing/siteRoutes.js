// Static site routes. Astro generates a real HTML file for every entry here,
// and the React shell receives the same route as a serializable island prop.

export const SITE_BASE = '/olympiad-studio';
export const BASE_PATH = `${SITE_BASE}/`;

export function withBase(path = '/') {
  const suffix = path === '/' || path === '' ? '/' : `/${path.replace(/^\/+/, '')}`;
  return `${SITE_BASE}${suffix}`;
}

export const homeHref = () => BASE_PATH;
export const dashboardHref = () => withBase('/dashboard');
export const allToolsHref = () => withBase('/all-tools');
export const notFoundHref = () => withBase('/404');

export function moduleHref(eventId, moduleId) {
  return withBase(`/events/${encodeURIComponent(eventId)}/${encodeURIComponent(moduleId)}`);
}

export function compilerHref(eventId) {
  return withBase(`/compiler/${encodeURIComponent(eventId)}`);
}

export function generalToolHref(toolId) {
  return withBase(`/general/${encodeURIComponent(toolId)}`);
}

export function isCompilerModule(eventId, moduleId) {
  return moduleId === `${eventId}-reference-compiler`;
}

/**
 * Build the complete static route manifest from the registries. Every registry
 * entry gets a real page, so adding a tool can never silently skip its URL.
 */
export function buildSiteRoutes({ eventRegistry, generalToolRegistry }) {
  const routes = [
    {
      kind: 'landing',
      path: homeHref(),
      title: 'Olympiad Studio',
      description: 'Rule-grounded Science Olympiad prep tools, practice logs, drills, and reference builders.'
    },
    {
      kind: 'dashboard',
      path: dashboardHref(),
      title: 'Dashboard · Olympiad Studio',
      description: 'Your starred Science Olympiad events, tools, and study progress in one workbench.'
    },
    {
      kind: 'all-tools',
      path: allToolsHref(),
      title: 'All Tools · Olympiad Studio',
      description: 'Browse every rule-grounded Science Olympiad prep tool in Olympiad Studio.'
    },
    {
      kind: 'not-found',
      path: notFoundHref(),
      title: 'Page not found · Olympiad Studio',
      description: 'The page you requested is not part of Olympiad Studio.'
    }
  ];

  for (const [eventId, event] of Object.entries(eventRegistry || {})) {
    for (const module of event.modules || []) {
      // Compiler modules have their own canonical /compiler/:eventId URL; a
      // second /events/... page would be duplicate content, so skip it here.
      if (isCompilerModule(eventId, module.id)) continue;
      routes.push({
        kind: 'module',
        eventId,
        moduleId: module.id,
        path: moduleHref(eventId, module.id),
        title: `${module.label} · ${event.name} · Olympiad Studio`,
        description: module.desc || `${module.label} for ${event.name} in Olympiad Studio.`,
        live: module.live !== false
      });
    }

    if ((event.modules || []).some((module) => isCompilerModule(eventId, module.id))) {
      routes.push({
        kind: 'compiler',
        eventId,
        path: compilerHref(eventId),
        title: `Reference & Study Compiler · ${event.name} · Olympiad Studio`,
        description: `Compile and print the allowed reference materials for ${event.name}.`,
        live: true
      });
    }
  }

  for (const tool of Object.values(generalToolRegistry || {})) {
    routes.push({
      kind: 'general',
      toolId: tool.id,
      path: generalToolHref(tool.id),
      title: `${tool.label} · Olympiad Studio`,
      description: tool.desc || `${tool.label} in Olympiad Studio.`,
      live: tool.live !== false
    });
  }

  return routes;
}

export function routesOfKind(routes, kind) {
  return routes.filter((route) => route.kind === kind);
}

export function siteRouteProps(route) {
  const props = { kind: route.kind };
  if (route.eventId) props.eventId = route.eventId;
  if (route.moduleId) props.moduleId = route.moduleId;
  if (route.toolId) props.toolId = route.toolId;
  return props;
}
