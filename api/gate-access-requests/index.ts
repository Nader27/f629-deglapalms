import { handleCreateAccessRequest } from '../../src/server/api-handlers';
import { clientIp, respond, VercelReq, VercelRes } from '../_http';

export default function handler(req: VercelReq, res: VercelRes) {
  return respond(req, res, 'POST', () => handleCreateAccessRequest(req.body as { gate_id?: unknown; token?: unknown }, clientIp(req)));
}
