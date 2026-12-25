import { VisitorInvitation } from '../../../models/visitor-access';
import { FRONT_GATE_ID } from '../../../models/gates';
import { invitationMessage, normalizePhone, whatsappUrl } from './invitation-message';

describe('invitation message helpers', () => {
  it('normalizes local and international phone numbers', () => {
    expect(normalizePhone('01001234567')).toBe('201001234567');
    expect(normalizePhone('0020 100 123 4567')).toBe('201001234567');
    expect(normalizePhone('+20 100 123 4567')).toBe('201001234567');
    expect(normalizePhone('')).toBe('');
  });

  it('builds a message with the PIN and scan link', () => {
    const inv = {
      visitor_name: 'Sam', pin_code: '123456', gate_id: FRONT_GATE_ID, max_entries: 2,
      date_from: '2026-01-01T10:00:00Z', date_to: '2026-01-02T10:00:00Z',
    } as VisitorInvitation;
    const msg = invitationMessage(inv, 'https://x.test');
    expect(msg).toContain('123456');
    expect(msg).toContain('Front Gate');
    expect(msg).toContain('https://x.test/scan?pin=123456');
    expect(whatsappUrl('hi there', '0100')).toBe('https://wa.me/20100?text=hi%20there');
  });
});
