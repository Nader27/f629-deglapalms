import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { join } from 'node:path';
import { gateAccessService } from './server/gate-access.service';

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
const angularApp = new AngularNodeAppEngine();

// Gate IDs - these match the database seeded values
const FRONT_GATE_ID = '613bc93a-4c52-43fe-84d1-86f90bccf2a9';
const BACK_GATE_ID = '018d7e29-4402-4ded-86f5-b5ca2a5052cf';

/**
 * API Endpoints for Visitor Access Control System
 */

// Middleware: Parse JSON for API routes
app.use('/api', express.json());

/**
 * POST /api/visitor-invitations
 * Create a new visitor invitation request
 * Body: { apartment_number, visitor_name, gate_id, date_from, date_to, max_entries }
 */
app.post('/api/visitor-invitations', async (req, res): Promise<void> => {
  try {
    const { apartment_number, visitor_name, gate_id, date_from, date_to, max_entries } = req.body;

    // Validate required fields
    if (!apartment_number || !visitor_name || !gate_id || !date_from || !date_to || !max_entries) {
      res.status(400).json({
        success: false,
        error: 'Missing required fields: apartment_number, visitor_name, gate_id, date_from, date_to, max_entries'
      });
      return;
    }

    // Validate apartment number (1-67)
    if (apartment_number < 1 || apartment_number > 67) {
      res.status(400).json({
        success: false,
        error: 'Invalid apartment number (must be 1-67)'
      });
      return;
    }

    // Validate gate ID
    if (gate_id !== FRONT_GATE_ID && gate_id !== BACK_GATE_ID) {
      res.status(400).json({
        success: false,
        error: 'Invalid gate ID'
      });
      return;
    }

    // Validate date range
    if (new Date(date_to) < new Date(date_from)) {
      res.status(400).json({
        success: false,
        error: 'date_to must be after date_from'
      });
      return;
    }

    // Validate max entries
    if (max_entries < 1) {
      res.status(400).json({
        success: false,
        error: 'max_entries must be at least 1'
      });
      return;
    }

    // In a real implementation, would call: await supabase.createVisitorInvitation(...)
    // For now, return mock response
    res.status(201).json({
      success: true,
      data: {
        id: 'mock-id-' + Date.now(),
        apartment_number,
        visitor_name,
        gate_id,
        date_from,
        date_to,
        max_entries,
        status: 'pending',
        created_at: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Error creating visitor invitation:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * POST /api/visitor-invitations/:id/approve
 * Admin approval of visitor invitation with PIN generation
 * Body: { pin_code } (optional - if not provided, one will be generated)
 */
app.post('/api/visitor-invitations/:id/approve', async (req, res): Promise<void> => {
  try {
    const { id } = req.params;
    const { pin_code } = req.body;

    if (!id) {
      res.status(400).json({
        success: false,
        error: 'Missing invitation ID'
      });
      return;
    }

    // Validate PIN if provided
    if (pin_code && !/^\d{6}$/.test(pin_code)) {
      res.status(400).json({
        success: false,
        error: 'PIN must be exactly 6 digits'
      });
      return;
    }

    // In real implementation: await supabase.approveVisitorInvitation(...)
    const generatedPin = pin_code || String(Math.floor(Math.random() * 1000000)).padStart(6, '0');

    res.json({
      success: true,
      data: {
        id,
        status: 'approved',
        pin_code: generatedPin,
        reviewed_at: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Error approving visitor invitation:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * POST /api/visitor-invitations/:id/decline
 * Admin decline of visitor invitation
 * Body: { decline_reason }
 */
app.post('/api/visitor-invitations/:id/decline', async (req, res): Promise<void> => {
  try {
    const { id } = req.params;
    const { decline_reason } = req.body;

    if (!id) {
      res.status(400).json({
        success: false,
        error: 'Missing invitation ID'
      });
      return;
    }

    if (!decline_reason) {
      res.status(400).json({
        success: false,
        error: 'decline_reason is required'
      });
      return;
    }

    // In real implementation: await supabase.declineVisitorInvitation(...)

    res.json({
      success: true,
      data: {
        id,
        status: 'declined',
        decline_reason,
        reviewed_at: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Error declining visitor invitation:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * POST /api/gate-access
 * Attempt gate access with PIN code (SERVER-SIDE SECURE ENDPOINT)
 * - Frontend sends only PIN and gate_id
 * - Backend validates PIN against database
 * - Backend calls webhook to device (kept secure on backend)
 * - Frontend never sees device webhook URLs
 *
 * Body: { gate_id, pin_code }
 */
app.post('/api/gate-access', async (req, res): Promise<void> => {
  try {
    const { gate_id, pin_code } = req.body;
    const ipAddress = req.ip || 'unknown';

    // Validate required fields
    if (!gate_id || !pin_code) {
      res.status(400).json({
        success: false,
        error: 'Missing required fields: gate_id, pin_code'
      });
      return;
    }

    // Validate gate ID format
    if (gate_id !== FRONT_GATE_ID && gate_id !== BACK_GATE_ID) {
      res.status(400).json({
        success: false,
        error: 'Invalid gate ID'
      });
      return;
    }

    // Call backend gate access service (handles all validation and webhook)
    const result = await gateAccessService.attemptAccess({
      gate_id,
      pin_code,
      ip_address: ipAddress
    });

    // Return result to frontend (without exposing webhook details)
    if (result.success) {
      res.status(200).json({
        success: true,
        data: {
          gateId: result.gateId,
          gateName: result.gateName,
          accessGranted: true,
          message: result.message
        }
      });
    } else {
      res.status(403).json({
        success: false,
        errorCode: result.errorCode,
        error: result.error
      });
    }
  } catch (error) {
    console.error('Error attempting gate access:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * GET /api/gates
 * List all gates with QR code URLs
 */
app.get('/api/gates', async (req, res) => {
  try {
    // In real implementation: const gates = await supabase.getGates();
    res.json({
      success: true,
      data: [
        {
          id: FRONT_GATE_ID,
          name: 'Front Gate',
          qr_url: `/gate?id=${FRONT_GATE_ID}`,
          created_at: new Date().toISOString()
        },
        {
          id: BACK_GATE_ID,
          name: 'Back Gate',
          qr_url: `/gate?id=${BACK_GATE_ID}`,
          created_at: new Date().toISOString()
        }
      ]
    });
  } catch (error) {
    console.error('Error fetching gates:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * GET /api/gates/:id
 * Get a specific gate with QR code URL
 */
app.get('/api/gates/:id', async (req, res): Promise<void> => {
  try {
    const { id } = req.params;

    // Validate gate ID
    if (id !== FRONT_GATE_ID && id !== BACK_GATE_ID) {
      res.status(404).json({
        success: false,
        error: 'Gate not found'
      });
      return;
    }

    const gateName = id === FRONT_GATE_ID ? 'Front Gate' : 'Back Gate';

    res.json({
      success: true,
      data: {
        id,
        name: gateName,
        qr_url: `/gate?id=${id}`,
        created_at: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Error fetching gate:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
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
