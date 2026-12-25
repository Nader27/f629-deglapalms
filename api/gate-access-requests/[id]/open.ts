import { handleOpenRequest } from '../../../src/server/api-handlers';
import { param, respond, VercelReq, VercelRes } from '../../_http';

export default function handler(req: VercelReq, res: VercelRes) {
  return respond(req, res, 'POST', () => handleOpenRequest(param(req, 'id')));
}
