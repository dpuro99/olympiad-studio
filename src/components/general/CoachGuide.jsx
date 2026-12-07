import { ACTIVE_SEASON } from '../../seasons/manifest.js';
import { dashboardHref } from '../../routing/siteRoutes.js';
import {
  Card,
  Collapsible,
  SectionHeading,
  ToolHeader
} from './ui/primitives';

export default function CoachGuide() {
  return (
    <div style={{ display: 'grid', gap: 18, maxWidth: 860 }}>
      <ToolHeader
        eyebrow="Coach & team guide"
        purpose="How a Science Olympiad team can use Olympiad Studio across a season — from first meeting to tournament day."
        manualReference={`${ACTIVE_SEASON.year} Division B/C Rules Manual`}
      />

      {/* ── 1. GETTING STARTED ── */}
      <Card style={{ display: 'grid', gap: 12 }}>
        <SectionHeading as="h3">1. First meeting — build the workspace</SectionHeading>
        <p style={{ margin: 0, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
          No accounts required. Send students to the <a href={dashboardHref()} style={{ color: 'var(--color-accent-primary)' }}>Dashboard</a> and have them star the events they are preparing. Each starred event adds its tools to their personal dashboard, grouped by event.
        </p>
        <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
          <li><strong>Choose events</strong> dropdown (top of Dashboard) — star/unstar with one click, changes persist in this browser.</li>
          <li><strong>All Tools</strong> page — shows every tool for every event, with filters. Useful for discovering tools outside starred events.</li>
          <li><strong>General tools</strong> — Generic Event Timer (WIDI, Boomilever, EV timers) and Practice History (account backup timeline) are available to everyone.</li>
        </ul>
      </Card>

      {/* ── 2. DAILY PREP ROUTINE ── */}
      <Card style={{ display: 'grid', gap: 12 }}>
        <SectionHeading as="h3">2. Daily prep — open the tool, enter data, see the result live</SectionHeading>
        <p style={{ margin: 0, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
          Every calculator and drill updates as you type — no Calculate button. Students enter measurements, record observations, or generate practice cases and get immediate feedback.
        </p>
        <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
          <li><strong>Calculators</strong> (EV Score, Gas Laws, Freshwater, LED, Boomilever Efficiency): enter numbers → see the score/result update live.</li>
          <li><strong>Logs & notebooks</strong> (EV RunLogger, Boomilever BuildLog, Anatomy Notes, Kinetics): save entries locally; sign in to back up to account.</li>
          <li><strong>Drills & ID</strong> (Mineral ID Key, Specimen Practice, Respiratory Data, Karyotype, Logic, System Diagram): generated or student-authored cases, instant grading.</li>
          <li><strong>Reference Compilers</strong> (Anatomy, Chem Lab, Circuit Lab, DG, Dynamic Planet, R&M): build allowed sheets/binders; mastery status drives pruning.</li>
        </ul>
      </Card>

      {/* ── 3. CROSS-DEVICE & ACCOUNT BACKUP ── */}
      <Card style={{ display: 'grid', gap: 12 }}>
        <SectionHeading as="h3">3. Cross-device backup (optional)</SectionHeading>
        <p style={{ margin: 0, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
          Sign in with Google to back up saved work to your account. It is <strong>opt-in</strong> — guests keep every tool. When a student signs in on a new device, their local work becomes the first backup; if the account already has a newer copy, they choose which to keep.
        </p>
        <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
          <li><strong>Practice History</strong> (General tools) — timeline of every backed-up record with timestamps.</li>
          <li><strong>Dashboard tracker</strong> — shows study progress from this browser <em>and</em> account backups; flags pending choices.</li>
          <li><strong>Conflict handling</strong> — explicit "Keep mine / Keep account" dialogs; never silent overwrites.</li>
        </ul>
      </Card>

      {/* ── 4. EVENT-SPECIFIC WORKFLOWS ── */}
      <Card style={{ display: 'grid', gap: 12 }}>
        <SectionHeading as="h3">4. Event workflows (suggested order)</SectionHeading>
        <p style={{ margin: 0, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
          Each event's tools are ordered in the Dashboard by a logical journey (learn → prepare → practice → record → reference). Click "Next" in the tracker rail or follow the event section order.
        </p>
        <Collapsible summary="Electric Vehicle (build → geometry → score → log)" defaultOpen={false}>
          <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
            <li>Course Geometry — explore pacing tradeoffs before building</li>
            <li>Score Calculator — verify the formula with example runs from the manual</li>
            <li>Run Logger — log every practice run with ES measurements</li>
            <li>Kit/Program Compliance — self-check before impound</li>
          </ul>
        </Collapsible>
        <Collapsible summary="Chemistry Lab (gas laws → kinetics → stoichiometry)" defaultOpen={false}>
          <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
            <li>Gas-Law Practice — live solver for PV=nRT, Dalton, Graham</li>
            <li>Kinetics Notebook — plan experiments, compute rates from measurements</li>
            <li>Stoichiometry & Nomenclature — generated practice with balancing, limiting reagent, naming</li>
          </ul>
        </Collapsible>
        <Collapsible summary="Circuit Lab (practice calc → digital logic → LED → hands-on sim)" defaultOpen={false}>
          <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
            <li>Circuit Practice — Ohm's law + series/parallel R_eq live</li>
            <li>Digital Logic Workbench — gates, K-maps, adders, drill</li>
            <li>LED Calculator — series resistor sizing with orientation check</li>
            <li>Safe Hands-On Simulator — three manual-listed DC tasks</li>
          </ul>
        </Collapsible>
        <Collapsible summary="Study events (Anatomy, DG, Chem Lab, Circuit Lab, Dynamic Planet, R&M — Reference Compiler)" defaultOpen={false}>
          <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
            <li>Use the Reference Compiler to build the allowed sheet/binder</li>
            <li>Mark objectives Confident as you master them — they auto-prune from the printed sheet</li>
            <li>Dashboard tracker rolls up all six compilers</li>
          </ul>
        </Collapsible>
        <Collapsible summary="Dynamic Planet (freshwater calc → map/hydrograph practice)" defaultOpen={false}>
          <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
            <li>Freshwater Toolbox — six cited calculators with unit-aware inputs</li>
            <li>Map & Hydrograph Practice — generated cases, seed-reproducible</li>
          </ul>
        </Collapsible>
        <Collapsible summary="Boomilever (estimator → build log → compliance)" defaultOpen={false}>
          <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
            <li>Efficiency Estimator — live mass/load → efficiency</li>
            <li>Build/Test Log — record prototypes, compare efficiency</li>
            <li>Structure Compliance — self-check geometry against manual</li>
          </ul>
        </Collapsible>
        <Collapsible summary="Anatomy (notes → respiratory data → diagram drill → process practice)" defaultOpen={false}>
          <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
            <li>Practice Notes — user-authored journal per system</li>
            <li>Respiratory Data Practice — generated spirometry/flow-volume/O2-Hb cases</li>
            <li>System Diagram Drill — click-to-label schematics</li>
            <li>Process Practice — ordering/classification for digestive/immune</li>
          </ul>
        </Collapsible>
        <Collapsible summary="Designer Genes (sequence → genetics → karyotype/meiosis)" defaultOpen={false}>
          <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
            <li>Molecular Sequence Workbench — transcribe, translate, mutate, restriction map</li>
            <li>Genetics Workbench — Punnett, Hardy–Weinberg, mapping, heritability</li>
            <li>Karyotype & Meiosis Drill — stage classification, nondisjunction, karyotypes</li>
          </ul>
        </Collapsible>
        <Collapsible summary="Rocks & Minerals (ID key → specimen practice)" defaultOpen={false}>
          <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
            <li>Mineral ID Key — filter official list by your observed properties</li>
            <li>Specimen Practice — drill recorded cards, generated MCQ/flashcard</li>
          </ul>
        </Collapsible>
        <Collapsible summary="Write It, Do It (timed relay)" defaultOpen={false}>
          <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
            <li>Timed Relay — full writer→builder→review rep with phase timers</li>
            <li>Generic Event Timer — WIDI 25/20 presets + custom</li>
          </ul>
        </Collapsible>
      </Card>

      {/* ── 5. TRUTHFULNESS REMINDERS ── */}
      <Card style={{ display: 'grid', gap: 12 }}>
        <SectionHeading as="h3">5. What this app is (and isn't)</SectionHeading>
        <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
          <li><strong>Rule-grounded</strong> — every calculator cites the manual section; generated cases state their basis.</li>
          <li><strong>Practice only</strong> — no official scores, no Event Supervisor rulings, no quiz banks.</li>
          <li><strong>Student-authored data</strong> — mineral properties, anatomy notes, kinetics experiments are yours.</li>
          <li><strong>Local-first</strong> — work stays in this browser unless you sign in and save to account.</li>
          <li><strong>No accounts required</strong> — guests get every tool.</li>
        </ul>
      </Card>

      {/* ── 6. TOURNY DAY ── */}
      <Card style={{ display: 'grid', gap: 12 }}>
        <SectionHeading as="h3">6. Tournament day</SectionHeading>
        <ul style={{ margin: 8, paddingLeft: 20, color: 'var(--color-text-secondary)', lineHeight: 1.8 }}>
          <li>Print Reference Compiler sheets (double-sided 8.5×11 or binder) — mastery-pruned, no fluff.</li>
          <li>Bring the official manual — this app does not replace it.</li>
          <li>EV: Run Logger has your practice history; Score Calculator verifies the formula.</li>
          <li>WIDI: Generic Event Timer with manual-timed phases.</li>
          <li>Boomilever: Compliance worksheet for last-minute self-check.</li>
          <li>Practice History shows when each backup was made (client & server timestamps).</li>
        </ul>
      </Card>

      <Card style={{ padding: 16, background: 'var(--color-background-info)', border: '1px solid var(--color-border-info)' }}>
        <p style={{ margin: 0, color: 'var(--color-text-info)', lineHeight: 1.6 }}>
          <strong>Questions?</strong> Every tool has a manual reference link. If a rule changes, the season data in <code>src/seasons/</code> is the single place to update — engines and UI stay untouched.
        </p>
      </Card>
    </div>
  );
}