import { handlePushNotify } from '../src/server/api-handlers';
import { clientIp, respond, VercelReq, VercelRes } from './_http';

export default function handler(req: VercelReq, res: VercelRes) {
  return respond(req, res, 'POST', () => handlePushNotify(req.body as { kind?: unknown; ref?: unknown }, clientIp(req)));
}
