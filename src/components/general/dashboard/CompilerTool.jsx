import { EVENT_REGISTRY } from '../../events/registry.js';
import { OBJECTIVE_TRACKER_SOURCES } from './objectiveTrackerSources.js';
import { dashboardHref } from '../../../routing/siteRoutes.js';

/**
 * One full-screen compiler surface for all six study events. The event
 * switcher changes only which config the shared compiler renders — it never
 * moves sheet data between events, because each config owns its own storage key.
 * Changing the event navigates to that compiler's generated URL.
 */
export default function CompilerTool({ eventId, currentUser, onCompilerChange }) {
  const sources = OBJECTIVE_TRACKER_SOURCES;
  const currentId = sources.some((source) => source.eventId === eventId)
    ? eventId
    : sources[0].eventId;

  const moduleFor = (id) => Object.values(EVENT_REGISTRY)
    .flatMap((event) => event.modules)
    .find((module) => module.id === `${id}-reference-compiler`);

  const activeModule = moduleFor(currentId);
  const Compiler = activeModule?.component;

  return (
    <>
      <section className="dashboard-band" aria-label="Compiler event selection" style={{ marginBottom: 18 }}>
        <div className="dashboard-band-head">
          <div>
            <p className="dashboard-subtitle">
              Build the notes sheet or binder you're allowed to bring. Choose which event you're compiling below.
            </p>
          </div>
          <label className="compiler-switch" htmlFor="compiler-event-select">
            <span>Compiler event</span>
            <select
              id="compiler-event-select"
              value={currentId}
              onChange={(event) => onCompilerChange(event.target.value)}
            >
              {sources.map((source) => (
                <option key={source.eventId} value={source.eventId}>{source.eventName}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {Compiler ? (
        <Compiler mod={activeModule} currentUser={currentUser} />
      ) : (
        <div className="dashboard-empty" role="alert">
          <i className="ti ti-alert-circle" aria-hidden="true" style={{ fontSize: 22, color: 'var(--color-text-warning)' }} />
          <strong>That compiler isn't available.</strong>
          <span>The event's compiler module could not be found in the registry.</span>
          <a className="breadcrumb-link dashboard-inline-action" href={dashboardHref()}>
            Back to your page
          </a>
        </div>
      )}
    </>
  );
}
