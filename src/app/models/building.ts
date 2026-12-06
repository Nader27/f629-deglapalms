export type BlockName = 'North' | 'Second' | 'Third' | 'South';
export type FloorName = 'Ground' | '1st' | '2nd' | '3rd' | 'Roof';
export type Side = 'right' | 'left';

export const FLOORS: FloorName[] = ['Ground', '1st', '2nd', '3rd', 'Roof'];
export const BLOCKS_TOP_TO_BOTTOM: BlockName[] = ['North', 'Second', 'Third', 'South'];

export interface Apartment {
    apt_number: string;
    floor: FloorName;
    block: BlockName;
    resident_name?: string | null;
    resident_phone?: string | null;
    owner_name?: string | null;
    owner_phone?: string | null;
    is_rented: boolean;
    has_paid: boolean;
    updated_at?: string;
}

export interface ResidentInfoApproval {
    id?: string;
    apt_number: string;
    resident_name?: string | null;
    resident_phone?: string | null;
    owner_name?: string | null;
    owner_phone?: string | null;
    is_rented: boolean;
    created_at?: string;
}

export type StaffRole = 'security' | 'admin';
export const STAFF_ROLES: readonly StaffRole[] = ['security', 'admin'];
export const STAFF_ROLE_LABELS: Record<StaffRole, string> = { security: 'Security', admin: 'Admin' };

export interface GateCard {
    id?: string;
    card_id: string;
    apt_number: string | null;
    /** Set when the key is held by building staff instead of an apartment (never both). */
    staff_role?: StaffRole | null;
    is_blocked?: boolean;
    created_at?: string;
}

/** Who a gate card is assigned to: an apartment, a staff role, or nobody. */
export interface GateCardHolder {
    apt_number: string | null;
    staff_role: StaffRole | null;
}

const STAFF_HOLDER_PREFIX = 'staff:';

/** Encodes a holder as a single select value: an apartment number or `staff:<role>`. */
export function gateCardHolderValue(card: Partial<GateCardHolder>): string {
    if (card.staff_role) return STAFF_HOLDER_PREFIX + card.staff_role;
    return card.apt_number ?? '';
}

export function parseGateCardHolder(value: string | null | undefined): GateCardHolder | null {
    const trimmed = (value ?? '').trim();
    if (!trimmed) return null;
    const role = trimmed.toLowerCase().replace(STAFF_HOLDER_PREFIX, '');
    if ((STAFF_ROLES as readonly string[]).includes(role)) return { apt_number: null, staff_role: role as StaffRole };
    const aptNumber = normalizeApartmentNumber(trimmed);
    return aptNumber ? { apt_number: aptNumber, staff_role: null } : null;
}

export function gateCardHolderLabel(card: Partial<GateCardHolder>): string {
    if (card.staff_role) return `${STAFF_ROLE_LABELS[card.staff_role]} (staff)`;
    return card.apt_number ? `Apartment ${card.apt_number}` : '';
}

export function normalizeApartmentNumber(aptNumber: string): string | null {
    const trimmed = aptNumber.trim();
    if (!/^\d+$/.test(trimmed) || trimmed.length > 3) return null;
    return trimmed.padStart(3, '0');
}

export function normalizeGateCardId(cardId: string): string | null {
    const trimmed = cardId.trim();
    if (!/^\d+$/.test(trimmed) || trimmed.length > 10) return null;
    return trimmed.padStart(10, '0');
}

function pad(n: number): string {
    return n.toString().padStart(3, '0');
}

// Right column numbers from North (top) to South (bottom), left column from South (bottom) back up to North (top).
// When hasGate is true, the last North-block left slot is the building gate and is simply never generated.
function standardFloorSlots(floor: FloorName, prefix: number, hasGate = false): Apartment[] {
    const slots: Apartment[] = [];

    BLOCKS_TOP_TO_BOTTOM.forEach((block, i) => {
        slots.push(makeApt(pad(prefix + i * 2 + 1), floor, block));
        slots.push(makeApt(pad(prefix + i * 2 + 2), floor, block));
    });

    const leftOrder = [...BLOCKS_TOP_TO_BOTTOM].reverse(); // South, Third, Second, North
    leftOrder.forEach((block, j) => {
        const first = prefix + 8 + j * 2 + 1;
        const second = prefix + 8 + j * 2 + 2;
        slots.push(makeApt(pad(first), floor, block));
        if (!(hasGate && block === 'North' && j === leftOrder.length - 1)) {
            slots.push(makeApt(pad(second), floor, block));
        }
    });

    return slots;
}

function makeApt(apt_number: string, floor: FloorName, block: BlockName): Apartment {
    return { apt_number, floor, block, is_rented: false, has_paid: false };
}

/** Full building layout (66 apartments; the gate takes the 67th ground-floor slot and is never generated). */
export function generateBuildingLayout(): Apartment[] {
    return [
        ...standardFloorSlots('Ground', 0, true),
        ...standardFloorSlots('1st', 100),
        ...standardFloorSlots('2nd', 200),
        ...standardFloorSlots('3rd', 300),
        // Roof only exists above the two middle blocks, left side only.
        makeApt('411', 'Roof', 'Third'),
        makeApt('412', 'Roof', 'Third'),
        makeApt('413', 'Roof', 'Second'),
        makeApt('414', 'Roof', 'Second'),
    ];
}

// Right column is local position 01-08 within a floor, left column is 09-16 — derived on the fly, never persisted.
export function apartmentSide(apt: Pick<Apartment, 'apt_number' | 'floor'>): Side {
    if (apt.floor === 'Roof') return 'left';
    const local = parseInt(apt.apt_number, 10) % 100;
    return local >= 1 && local <= 8 ? 'right' : 'left';
}

