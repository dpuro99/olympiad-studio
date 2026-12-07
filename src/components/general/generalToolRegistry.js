import { lazy } from 'react';
import { ACTIVE_SEASON } from '../../seasons/manifest.js';

// Cross-event tools are registered here, not in the event registry. They share
// the app's tool overlay but never masquerade as a Science Olympiad event.
export const GENERAL_TOOL_REGISTRY = Object.freeze({
  'generic-timer': Object.freeze({
    id: 'generic-timer',
    ti: 'ti-timer',
    label: 'Generic Event Timer',
    cat: 'Practice',
    stage: 'practice',
    gain: 'Cited time windows and live practice countdowns',
    desc: 'Run the written time windows with a live countdown, or set your own practice interval.',
    live: true,
    requiresAuth: false,
    manualReference: ACTIVE_SEASON.manualLabel,
    component: lazy(() => import('./GenericEventTimer.jsx'))
  }),
  'practice-history': Object.freeze({
    id: 'practice-history',
    ti: 'ti-history',
    label: 'Practice History',
    cat: 'Reference',
    stage: 'reference',
    gain: 'Cross-device backup timeline for every tool',
    desc: 'See every practice record you have backed up to your account, with timestamps from each device.',
    live: true,
    requiresAuth: true,
    manualReference: ACTIVE_SEASON.manualLabel,
    component: lazy(() => import('./PracticeHistory.jsx'))
  }),
  'coach-guide': Object.freeze({
    id: 'coach-guide',
    ti: 'ti-users',
    label: 'Coach & Team Guide',
    cat: 'Reference',
    stage: 'learn',
    gain: 'How a team uses this studio across a season',
    desc: 'A one-pager for coaches: workspace setup, daily routines, event workflows, backup, and tournament-day checklist.',
    live: true,
    requiresAuth: false,
    manualReference: ACTIVE_SEASON.manualLabel,
    component: lazy(() => import('./CoachGuide.jsx'))
  })
});
