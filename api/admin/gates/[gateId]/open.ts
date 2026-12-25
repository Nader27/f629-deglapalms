import { bearerToken, handleAdminOpen } from '../../../../src/server/api-handlers';
import { header, param, respond, VercelReq, VercelRes } from '../../../_http';

export default function handler(req: VercelReq, res: VercelRes) {
  return respond(req, res, 'POST', () => handleAdminOpen(param(req, 'gateId'), bearerToken(header(req, 'authorization'))));
}
