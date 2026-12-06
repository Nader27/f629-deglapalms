export const MAX_PAYMENT_COLLECTIONS = 3;

export interface PaymentCollection {
    id: number;
    name_en: string;
    name_ar: string;
    amount: number;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface CollectionStatus {
    collection: PaymentCollection;
    /** Cumulative income needed to earn this collection's check. */
    threshold: number;
    /** Part of this collection's amount already covered by the apartment's income. */
    covered: number;
    paid: boolean;
}

export const DEFAULT_PAYMENT_COLLECTIONS: PaymentCollection[] = [
    { id: 1, name_en: 'Gate', name_ar: 'البوابة', amount: 2000, is_active: true },
];

// Tailwind classes are listed literally so the build keeps them.
const SLOT_COLORS = [
    { badge: 'bg-emerald-500', bar: 'bg-emerald-500', text: 'text-emerald-400' },
    { badge: 'bg-orange-500', bar: 'bg-orange-500', text: 'text-orange-400' },
    { badge: 'bg-fuchsia-500', bar: 'bg-fuchsia-500', text: 'text-fuchsia-400' },
];

export function collectionColor(collection: Pick<PaymentCollection, 'id'>) {
    return SLOT_COLORS[(collection.id - 1) % SLOT_COLORS.length] ?? SLOT_COLORS[0];
}

export function normalizeCollection(row: Partial<PaymentCollection> & { amount?: number | string | null }): PaymentCollection {
    return {
        id: Number(row.id),
        name_en: row.name_en ?? '',
        name_ar: row.name_ar ?? '',
        amount: Number(row.amount ?? 0),
        is_active: row.is_active ?? true,
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

export function activeCollections(collections: readonly PaymentCollection[]): PaymentCollection[] {
    return collections.filter(c => c.is_active).sort((a, b) => a.id - b.id);
}

export function totalDue(collections: readonly PaymentCollection[]): number {
    return activeCollections(collections).reduce((sum, c) => sum + c.amount, 0);
}

/** Income fills active collections in slot order; a check is earned once income covers every amount up to it. */
export function collectionStatuses(income: number, collections: readonly PaymentCollection[]): CollectionStatus[] {
    let threshold = 0;
    return activeCollections(collections).map(collection => {
        const start = threshold;
        threshold += collection.amount;
        const covered = Math.min(collection.amount, Math.max(0, income - start));
        return { collection, threshold, covered, paid: income >= threshold };
    });
}

export function remainingAmount(income: number, collections: readonly PaymentCollection[]): number {
    return Math.max(0, totalDue(collections) - income);
}

export function nextUnpaidCollection(income: number, collections: readonly PaymentCollection[]): PaymentCollection | null {
    return collectionStatuses(income, collections).find(status => !status.paid)?.collection ?? null;
}

export function isFullyPaid(income: number, collections: readonly PaymentCollection[]): boolean {
    const active = activeCollections(collections);
    return active.length > 0 && income >= totalDue(active);
}

export function collectionName(collection: PaymentCollection, lang: 'en' | 'ar'): string {
    return lang === 'ar' ? collection.name_ar : collection.name_en;
}

export function incomeByApartment(transactions: readonly { type: string; amount: number | string; apt_number?: string | null }[]): Map<string, number> {
    const totals = new Map<string, number>();
    for (const transaction of transactions) {
        if (transaction.type !== 'income' || !transaction.apt_number) continue;
        totals.set(transaction.apt_number, (totals.get(transaction.apt_number) ?? 0) + Number(transaction.amount));
    }
    return totals;
}

export function nextCollectionSlot(collections: readonly PaymentCollection[]): number | null {
    const used = new Set(collections.map(c => c.id));
    for (let slot = 1; slot <= MAX_PAYMENT_COLLECTIONS; slot++) {
        if (!used.has(slot)) return slot;
    }
    return null;
}
