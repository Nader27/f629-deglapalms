import { VisitorInvitation } from '../../../models/visitor-access';

export type PinFilter = 'all' | 'active' | 'pending' | 'inactive';

export interface PinState {
  key: 'active' | 'pending' | 'inactive';
  label: string;
  css: string;
}

export function gateBaseUrl(): string {
  if (typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.host}`;
  }
  return 'http://localhost:4000';
}

export function gateQrUrl(gateId: string): string {
  return `${gateBaseUrl()}/gate/${gateId}`;
}

export function pinState(inv: VisitorInvitation): PinState {
  if (inv.status === 'pending') return { key: 'pending', label: 'Pending', css: 'bg-yellow-100 text-yellow-700' };
  if (inv.status === 'declined') {
    const revoked = !!inv.pin_code;
    return { key: 'inactive', label: revoked ? 'Revoked' : 'Declined', css: 'bg-red-100 text-red-700' };
  }
  if (new Date(inv.date_to).getTime() < Date.now()) return { key: 'inactive', label: 'Expired', css: 'bg-slate-200 text-slate-700' };
  if (inv.entries_used >= inv.max_entries) return { key: 'inactive', label: 'Used up', css: 'bg-slate-200 text-slate-700' };
  return { key: 'active', label: 'Active', css: 'bg-emerald-100 text-emerald-700' };
}

export function matchesPinFilter(inv: VisitorInvitation, filter: PinFilter): boolean {
  return filter === 'all' || pinState(inv).key === filter;
}
