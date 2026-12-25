import { bearerToken, handleWebhookStatus } from '../../src/server/api-handlers';
import { header, respond, VercelReq, VercelRes } from '../_http';

export default function handler(req: VercelReq, res: VercelRes) {
  return respond(req, res, 'GET', () => handleWebhookStatus(bearerToken(header(req, 'authorization'))));
}
