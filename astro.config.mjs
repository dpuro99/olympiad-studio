import { defineConfig } from 'astro/config';
import react from '@astrojs/react';

// One generated HTML document per URL. React is used only as an island on top
// of those documents, so the site can stay on GitHub Pages today and move to
// SSR later without rewriting the event tools.
export default defineConfig({
  site: 'https://dpuro99.github.io',
  base: '/olympiad-studio',
  output: 'static',
  // The dev toolbar injects its own headings and overlays the lower viewport,
  // which breaks the browser harness's a11y and drawer-click guards.
  devToolbar: { enabled: false },
  integrations: [react()],
  vite: {
    // Astro defaults client env to PUBLIC_ only, but this app reads
    // VITE_SUPABASE_*/VITE_GA4_* from src/ at runtime. Without this the
    // deployed bundle ships `isSupabaseConfigured === false` and sign-in is
    // silently inert while local dev still works.
    envPrefix: ['PUBLIC_', 'VITE_'],
    build: {
      // React + Supabase + framer-motion share one hydration chunk; the
      // per-tool chunks remain lazy and small. Raise the framework advisory
      // rather than ship a misleading warning on every build.
      chunkSizeWarningLimit: 1000,
    },
  },
});
