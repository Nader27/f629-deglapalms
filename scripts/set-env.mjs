import { writeFileSync } from 'node:fs';

// Populates src/environments/environment.ts from environment variables at build time
// (set these as Environment Variables in your Vercel/Netlify project settings).
const supabaseUrl = process.env['SUPABASE_URL'];
const supabaseKey = process.env['SUPABASE_KEY'];
const adminPin = process.env['ADMIN_PIN'] ?? '';
const pin = process.env['PIN'] ?? '';

// Gate device webhook configuration
// Environment variables format: GATE_DEVICE_<GATE_NAME>_WEBHOOK_URL
// Example: GATE_DEVICE_FRONT_GATE_WEBHOOK_URL=https://...
const gateDeviceConfig = {};
const gateNames = ['FRONT_GATE', 'BACK_GATE'];

gateNames.forEach(gateName => {
    const webhookUrl = process.env[`GATE_DEVICE_${gateName}_WEBHOOK_URL`];
    if (webhookUrl) {
        gateDeviceConfig[gateName.replace(/_/g, ' ').toLowerCase()] = {
            webhook_url: webhookUrl
        };
    }
});

// Webhook secret for HMAC validation (optional)
const webhookSecret = process.env['WEBHOOK_SECRET'] ?? '';

if (!supabaseUrl || !supabaseKey) {
    console.warn('[set-env] SUPABASE_URL / SUPABASE_KEY not set — keeping existing src/environments/environment.ts.');
    process.exit(0);
}

const content = `export const environment = {
  production: true,
  supabaseUrl: '${supabaseUrl}',
  supabaseKey: '${supabaseKey}',
  admin_pin: '${adminPin}',
  pin: '${pin}',
  gate_device_config: ${JSON.stringify(gateDeviceConfig, null, 2)},
  webhook_secret: '${webhookSecret}',
};
`;

writeFileSync('src/environments/environment.ts', content);
console.log('[set-env] src/environments/environment.ts generated from environment variables.');
