# Gate Access Webhook Configuration

## Overview

The gate access system securely controls gates through webhooks. **All webhook calls are made from the backend server only** — the frontend never has direct access to webhook URLs for security reasons.

## Security Architecture

```
┌──────────────┐                    ┌──────────────┐                    ┌─────────────┐
│   Browser    │                    │   Backend    │                    │  Device     │
│  (Frontend)  │                    │   Server     │                    │ (Gate Ctrl) │
└──────────────┘                    └──────────────┘                    └─────────────┘
       │                                   │                                   │
       │  POST /api/gate-access            │                                   │
       │  { gate_id, pin_code }            │                                   │
       ├──────────────────────────────────>│                                   │
       │                                   │                                   │
       │                       ✓ Validate PIN                                  │
       │                       ✓ Check dates                                   │
       │                       ✓ Check entry limit                             │
       │                       ✓ Increment usage                               │
       │                                   │                                   │
       │                                   │  POST {webhook_url}               │
       │                                   │  { gateId, action, timestamp }    │
       │                                   ├──────────────────────────────────>│
       │                                   │                                   │
       │                                   │                      ✓ Gate opens │
       │                                   │                                   │
       │                                   │<──────────────────────────────────┤
       │                                   │       HTTP 200 OK                 │
       │                                   │                                   │
       │<──────────────────────────────────┤                                   │
       │  HTTP 200 OK { gateId, gateName } │                                   │
       │                                   │                                   │
```

## Configuration Methods

### Method 1: Environment Variables (Recommended)

Configure webhook URLs via environment variables in your deployment platform:

```bash
# Vercel, AWS Lambda, etc.
GATE_DEVICE_FRONT_GATE_WEBHOOK_URL=https://your-webhook-url/api/gate
GATE_DEVICE_BACK_GATE_WEBHOOK_URL=https://your-webhook-url/api/gate
WEBHOOK_SECRET=your-hmac-secret-key  # Optional
```

The system automatically converts these to:
```javascript
{
  "front gate": {
    "webhook_url": "https://your-webhook-url/api/gate"
  },
  "back gate": {
    "webhook_url": "https://your-webhook-url/api/gate"
  }
}
```

### Method 2: Testing with Webhook.site

For development/testing, use [webhook.site](https://webhook.site):

1. Visit https://webhook.site
2. Copy your unique URL (e.g., `https://webhook.site/abc123def456`)
3. Set as environment variable:
   ```bash
   GATE_DEVICE_FRONT_GATE_WEBHOOK_URL=https://webhook.site/abc123def456
   ```
4. Gate access attempts will POST to your webhook and you can inspect them in webhook.site

## Webhook Payload Format

### Request to Device

```json
{
  "gateId": "613bc93a-4c52-43fe-84d1-86f90bccf2a9",
  "gateName": "Front Gate",
  "action": "open",
  "timestamp": "2026-12-06T19:30:00.000Z",
  "secret": "your-hmac-secret-key"
}
```

### Expected Response

```json
HTTP 200 OK
```

The backend considers any 2xx response a success. The gate control should:
- Return 200 OK if the command was successfully processed
- Trigger the physical gate opening/closing mechanism
- Handle retries if the first request fails (backend will retry up to 3 times with exponential backoff)

## Supported Device Types

### Shelly Devices

For Shelly relay devices:

```bash
GATE_DEVICE_FRONT_GATE_WEBHOOK_URL=http://192.168.1.100/rpc/Switch.Set
```

The backend sends a compatible JSON-RPC payload.

### eWeLink Devices

For eWeLink WiFi switches:

```bash
GATE_DEVICE_FRONT_GATE_WEBHOOK_URL=https://api.ewelink.cc/v2/device/switch
```

The backend sends the eWeLink API format.

### Generic HTTP Webhook

For any other device accepting HTTP POST:

```bash
GATE_DEVICE_FRONT_GATE_WEBHOOK_URL=https://your-custom-api.com/gate/open
```

The backend sends a standard JSON payload with gate information.

### Tailscale (Private Network)

For Tailscale-connected devices:

```bash
GATE_DEVICE_FRONT_GATE_WEBHOOK_URL=http://gate-server.tailnet/open
```

Requires Tailscale VPN connection established on server.

## Rate Limiting

The backend enforces rate limiting per IP address:

- **Failed Attempts**: 3 failed PIN attempts = 15 minute lockout
- **Status Code**: Returns `403 Forbidden` with error code `RATE_LIMITED`
- **Per Gate**: Rate limits are per gate and per IP combination

## Error Codes

The API returns these error codes:

| Code | Status | Meaning |
|------|--------|---------|
| `RATE_LIMITED` | 403 | Too many failed attempts, try again later |
| `INVALID_PIN_FORMAT` | 400 | PIN not 6 digits |
| `INVALID_PIN` | 403 | PIN not found or not approved |
| `WRONG_GATE` | 403 | PIN is for a different gate |
| `EXPIRED` | 403 | Invitation date range invalid |
| `EXHAUSTED` | 403 | Maximum entries used |
| `SERVER_ERROR` | 500 | Internal server error |

## Webhook Retry Logic

If the webhook fails, the backend automatically retries:

```javascript
Attempt 1: Immediate
Attempt 2: Wait 1 second
Attempt 3: Wait 2 seconds  
Attempt 4: Wait 4 seconds
Timeout:   5 seconds per request
```

**Note**: Retries happen server-side only. The frontend receives a response after all retries complete.

## Logging

All gate access attempts are logged to Supabase `gate_access_logs` table:

```sql
-- Successful access
{
  gate_id: "613bc93a-4c52-43fe-84d1-86f90bccf2a9",
  source_id: "invitation-id",
  visitor_name: "John Doe",
  apartment_number: 101,
  success: true,
  error_message: null,
  ip_address: "192.168.1.1"
}

-- Failed access
{
  gate_id: "613bc93a-4c52-43fe-84d1-86f90bccf2a9",
  source_id: null,
  success: false,
  error_code: "INVALID_PIN",
  error_message: "PIN not found or not approved",
  ip_address: "192.168.1.1"
}
```

## Testing

### Local Development

1. Set webhook URL to webhook.site:
   ```bash
   GATE_DEVICE_FRONT_GATE_WEBHOOK_URL=https://webhook.site/your-unique-url
   ```

2. Create a test invitation in Supabase:
   - Gate ID: `613bc93a-4c52-43fe-84d1-86f90bccf2a9`
   - PIN: `123456`
   - Status: `approved`
   - Date range: Today ± 1 day
   - Max entries: 5

3. Visit gate access page and enter the PIN

4. Check webhook.site for the request

### Production Checks

1. Test endpoint: `POST /api/gate-access`
   ```bash
   curl -X POST http://localhost:4000/api/gate-access \
     -H "Content-Type: application/json" \
     -d '{"gate_id":"613bc93a-4c52-43fe-84d1-86f90bccf2a9","pin_code":"123456"}'
   ```

2. Check server logs for webhook delivery status

3. Verify gate response in Supabase logs

## Migration from Frontend Webhooks

If you previously had webhook URLs exposed in the frontend:

1. ✅ Remove all webhook URLs from frontend code
2. ✅ Remove WebhookService calls from gate-access.component.ts
3. ✅ Add environment variables to your deployment
4. ✅ Test with webhook.site
5. ✅ Deploy backend service with real device URLs
6. ✅ Monitor Supabase `gate_access_logs` table

## Troubleshooting

### Webhook not being called
- Check environment variable format: `GATE_DEVICE_<GATE_NAME>_WEBHOOK_URL`
- Ensure gate_name matches exactly (case-insensitive internally)
- Verify webhook URL is reachable from server
- Check server logs for errors

### Webhook returns error
- Verify device is online and responding
- Check device webhook endpoint format
- Test device webhook manually with curl
- Review device documentation for correct payload format

### Rate limit blocking access
- Wait 15 minutes for rate limit to reset
- Check IP address in Supabase logs
- Verify PIN is correct
- Test from different IP if testing manually

### Invitation not found
- Verify PIN exists in Supabase `visitor_invitations` table
- Check status is `approved` (not `pending` or `declined`)
- Verify date range includes today
- Ensure max_entries > entries_used

## Security Best Practices

1. **Never log PINs**: Backend logs invitation IDs, not actual PINs
2. **HTTPS Only**: Use HTTPS URLs for all webhooks in production
3. **Webhook Secret**: Include `WEBHOOK_SECRET` env var for HMAC verification
4. **Rate Limiting**: Backend enforces rate limits per IP
5. **IP Whitelisting**: Consider restricting webhook sender IPs at device level
6. **Network Security**: Use Tailscale or VPN for private network access
7. **Audit Logs**: Review gate_access_logs regularly for suspicious patterns

## Support for New Devices

To add support for a new device type:

1. Document the webhook endpoint and payload format
2. Update environment variable naming convention
3. Modify backend `gateAccessService` to handle new payload format
4. Test with webhook.site first
5. Create migration guide for users
