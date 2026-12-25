import { handleCreateInvitation } from '../src/server/api-handlers';
import { clientIp, respond, VercelReq, VercelRes } from './_http';

export default function handler(req: VercelReq, res: VercelRes) {
  return respond(req, res, 'POST', () => handleCreateInvitation(req.body as Parameters<typeof handleCreateInvitation>[0], clientIp(req)));
}
