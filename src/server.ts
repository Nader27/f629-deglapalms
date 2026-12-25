import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { join } from 'node:path';
import { bearerToken, handleAdminOpen, handleCreateAccessRequest, handleCreateInvitation, handleGateAccess, handleOpenRequest, handlePushNotify, handleWebhookStatus } from './server/api-handlers';

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
const angularApp = new AngularNodeAppEngine();

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(), microphone=()');
  next();
});

// The same handlers are exposed as Vercel functions in /api (see docs/GATE-SYSTEM.md).
app.use('/api', express.json({ limit: '10kb' }));

app.post('/api/gate-access', async (req, res): Promise<void> => {
  const result = await handleGateAccess(req.body, req.ip || 'unknown');
  res.status(result.status).json(result.body);
});

app.post('/api/gate-access-requests', async (req, res): Promise<void> => {
  const result = await handleCreateAccessRequest(req.body, req.ip || 'unknown');
  res.status(result.status).json(result.body);
});

app.post('/api/visitor-invitations', async (req, res): Promise<void> => {
  const result = await handleCreateInvitation(req.body, req.ip || 'unknown');
  res.status(result.status).json(result.body);
});

app.post('/api/push-notify', async (req, res): Promise<void> => {
  const result = await handlePushNotify(req.body, req.ip || 'unknown');
  res.status(result.status).json(result.body);
});

app.post('/api/gate-access-requests/:id/open', async (req, res): Promise<void> => {
  const result = await handleOpenRequest(req.params.id);
  res.status(result.status).json(result.body);
});

app.get('/api/admin/gate-webhooks', async (req, res): Promise<void> => {
  const result = await handleWebhookStatus(bearerToken(req.headers.authorization));
  res.status(result.status).json(result.body);
});

app.post('/api/admin/gates/:gateId/open', async (req, res): Promise<void> => {
  const result = await handleAdminOpen(req.params['gateId'], bearerToken(req.headers.authorization));
  res.status(result.status).json(result.body);
});

/**
 * Serve static files from /browser
 */
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) =>
      response ? writeResponseToNodeResponse(response, res) : next(),
    )
    .catch(next);
});

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);
