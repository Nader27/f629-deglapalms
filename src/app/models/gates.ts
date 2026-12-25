/** The building's two gates. IDs match the rows seeded in migrations/001-init-gates.sql. */
export interface GateDef {
  id: string;
  name: string;
  nameAr: string;
}

export const FRONT_GATE_ID = '613bc93a-4c52-43fe-84d1-86f90bccf2a9';
export const BACK_GATE_ID = '018d7e29-4402-4ded-86f5-b5ca2a5052cf';

export const GATES: readonly GateDef[] = [
  { id: FRONT_GATE_ID, name: 'Front Gate', nameAr: 'البوابة الأمامية' },
  { id: BACK_GATE_ID, name: 'Back Gate', nameAr: 'البوابة الخلفية' },
];

export function isKnownGateId(id: unknown): id is string {
  return GATES.some(g => g.id === id);
}

export function gateName(id: string): string {
  return GATES.find(g => g.id === id)?.name ?? 'Gate';
}

export function gateNameAr(id: string): string {
  return GATES.find(g => g.id === id)?.nameAr ?? 'البوابة';
}

/** Apartments ending in 07-10 use the front gate; all others use the back gate. */
export function gateIdForApartment(aptNumber: number): string {
  return [7, 8, 9, 10].includes(aptNumber % 100) ? FRONT_GATE_ID : BACK_GATE_ID;
}
