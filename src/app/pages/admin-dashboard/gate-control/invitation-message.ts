import { VisitorInvitation } from '../../../models/visitor-access';
import { gateName, gateNameAr } from '../../../models/gates';

export function invitationMessage(inv: VisitorInvitation, baseUrl: string): string {
  const gate = gateName(inv.gate_id);
  const gateAr = gateNameAr(inv.gate_id);
  const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const link = `${baseUrl}/scan?pin=${encodeURIComponent(inv.pin_code ?? '')}`;
  return [
    `🏢 *Deglapalms F629*`,
    `🔑 *Gate Invitation*`,
    ``,
    `Hello ${inv.visitor_name} 👋`,
    `You're invited. Use the PIN below at the gate:`,
    ``,
    `🔢 PIN: *${inv.pin_code}*`,
    `🚪 Gate: ${gate}`,
    `🕒 From: ${fmt(inv.date_from)}`,
    `🕓 Until: ${fmt(inv.date_to)}`,
    `🔁 Entries: ${inv.max_entries}`,
    ``,
    `📲 Tap to scan the gate QR code and open the gate:`,
    link,
    ``,
    `━━━━━━━━━━━━`,
    ``,
    `🏢 *ديجلا بالمز F629*`,
    `🔑 *دعوة دخول*`,
    ``,
    `أهلاً ${inv.visitor_name} 👋`,
    `استخدم الرقم السري التالي عند البوابة:`,
    ``,
    `🔢 الرقم السري: *${inv.pin_code}*`,
    `🚪 البوابة: ${gateAr}`,
    `🕒 من: ${fmt(inv.date_from)}`,
    `🕓 حتى: ${fmt(inv.date_to)}`,
    `🔁 عدد مرات الدخول: ${inv.max_entries}`,
    ``,
    `📲 اضغط لمسح كود البوابة وفتحها:`,
    link,
  ].join('\n');
}

/** Local numbers starting with 0 are treated as Egyptian (+20). */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0')) return `20${digits.slice(1)}`;
  return digits;
}

/** WhatsApp link with the message, addressed to the phone when known. */
export function whatsappUrl(message: string, phone: string): string {
  return `https://wa.me/${normalizePhone(phone)}?text=${encodeURIComponent(message)}`;
}
