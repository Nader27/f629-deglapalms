import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
  // Dynamic gate access route - must be rendered on-demand
  {
    path: 'gate/:id',
    renderMode: RenderMode.Server
  },
  {
    path: 'scan',
    renderMode: RenderMode.Client
  },
  // Admin pages depend on the browser-only login session, so they are never rendered on the server.
  {
    path: 'admin/**',
    renderMode: RenderMode.Client
  },
  // All other routes can be prerendered
  {
    path: '**',
    renderMode: RenderMode.Prerender
  }
];
