# Development

## Commands

- Dev: `npm start` (runs `scripts/set-env.mjs`, then `ng serve`)
- Build: `npm run build`. The initial-bundle budget warning (~600 kB vs 500 kB) is known; most of it is Angular + supabase-js. `qrcode` and `jsqr` are lazy-loaded.
- Tests: `npx ng test --watch=false` (Vitest, jsdom)

## Environment

`src/environments/environment.ts` is **gitignored** – never commit or print it. Copy `environment.ts.example`. On Vercel it is generated from `SUPABASE_URL`, `SUPABASE_KEY`, `ADMIN_PIN`, `PIN`, `GATE_DEVICE_CONFIG`, `WEBHOOK_SECRET`.

## Testing conventions

- Mock `SupabaseService`: `{ provide: SupabaseService, useValue: { method: vi.fn() } }` + `provideRouter([])`.
- Zoneless async init: after `fixture.detectChanges()` run `await new Promise(r => setTimeout(r)); await fixture.whenStable(); fixture.detectChanges();`.
- Keep all `@angular/*` packages on the same version.
