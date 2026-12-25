import { handleGateAccess } from '../src/server/api-handlers';
import { clientIp, respond, VercelReq, VercelRes } from './_http';

export default function handler(req: VercelReq, res: VercelRes) {
  return respond(req, res, 'POST', () => handleGateAccess(req.body as { gate_id?: string; pin_code?: string }, clientIp(req)));
}
