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
// Preferred: a single GATE_DEVICE_CONFIG JSON variable, e.g.
//   {"front gate":{"webhook_url":"https://..."},"back gate":{"webhook_url":"https://..."}}
// (a plain URL string per gate is also accepted).
// Legacy per-gate GATE_DEVICE_<GATE_NAME>_WEBHOOK_URL variables are still used as a fallback.
const gateDeviceConfig = {};
const normalizeName = name => name.replace(/[_-]+/g, ' ').trim().toLowerCase();

const rawConfig = process.env['GATE_DEVICE_CONFIG'];
if (rawConfig) {
    try {
        for (const [name, value] of Object.entries(JSON.parse(rawConfig))) {
            const entry = typeof value === 'string' ? { webhook_url: value } : value;
            if (entry && entry.webhook_url) {
                gateDeviceConfig[normalizeName(name)] = entry;
            }
        }
    } catch {
        console.warn('[set-env] GATE_DEVICE_CONFIG is not valid JSON — ignoring it.');
    }
}

['FRONT_GATE', 'BACK_GATE'].forEach(gateName => {
    const key = normalizeName(gateName);
    const webhookUrl = process.env[`GATE_DEVICE_${gateName}_WEBHOOK_URL`];
    if (webhookUrl && !gateDeviceConfig[key]) {
        gateDeviceConfig[key] = { webhook_url: webhookUrl };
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
  vapid_public_key: '${process.env['VAPID_PUBLIC_KEY'] ?? ''}',
};
`;

writeFileSync('src/environments/environment.ts', content);
console.log('[set-env] src/environments/environment.ts generated from environment variables.');
