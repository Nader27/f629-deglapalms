import { FinanceService } from './finance.service';
import { SupabaseService } from './supabase.service';
import { DEFAULT_PAYMENT_COLLECTIONS, PaymentCollection } from '../models/payments';

const gate: PaymentCollection = { id: 1, name_en: 'Gate', name_ar: 'البوابة', amount: 2000, is_active: true };
const cameras: PaymentCollection = { id: 2, name_en: 'Building Cameras', name_ar: 'كاميرات المبنى', amount: 1000, is_active: true };

function setup(overrides: Partial<Record<keyof SupabaseService, unknown>> = {}) {
  const supabase = {
    getPaymentCollections: vi.fn().mockResolvedValue([cameras, gate]),
    getTransactions: vi.fn().mockResolvedValue([]),
    addTransaction: vi.fn(async (t: object) => ({ id: 'new', ...t })),
    deleteTransaction: vi.fn().mockResolvedValue(undefined),
    syncApartmentPaymentStatus: vi.fn().mockResolvedValue({}),
    ...overrides,
  };
  return { finance: new FinanceService(supabase as unknown as SupabaseService), supabase };
}

describe('FinanceService collections', () => {
  it('loads collections sorted by slot and exposes the total due', async () => {
    const { finance } = setup();
    await finance.loadCollections();
    expect(finance.collections().map(c => c.id)).toEqual([1, 2]);
    expect(finance.totalDue()).toBe(3000);
  });

  it('falls back to the default Gate collection when loading fails', async () => {
    const { finance } = setup({ getPaymentCollections: vi.fn().mockRejectedValue(new Error('offline')) });
    await finance.loadCollections();
    expect(finance.collections()).toEqual(DEFAULT_PAYMENT_COLLECTIONS);
  });

  it('computes income and remaining per apartment from income transactions only', () => {
    const { finance } = setup();
    finance.setCollections([gate, cameras]);
    finance.transactions.set([
      { type: 'income', amount: 2000, title: 'Gate', apt_number: '101' },
      { type: 'income', amount: '500' as unknown as number, title: 'Cameras', apt_number: '101' },
      { type: 'expense', amount: 9000, title: 'Repair', apt_number: '101' },
      { type: 'income', amount: 100, title: 'Donation', apt_number: null },
    ]);
    expect(finance.incomeFor('101')).toBe(2500);
    expect(finance.remainingFor('101')).toBe(500);
    expect(finance.remainingFor('102')).toBe(3000);
  });

  it('syncs the apartment paid flag against all collections after adding income', async () => {
    const { finance, supabase } = setup();
    finance.setCollections([gate, cameras]);
    await finance.addTransaction({ type: 'income', amount: 1000, title: 'Cameras', apt_number: '101' });
    expect(supabase.syncApartmentPaymentStatus).toHaveBeenCalledWith('101', [gate, cameras]);
    expect(finance.remainingFor('101')).toBe(2000);
  });

  it('re-syncs the apartment after deleting its transaction', async () => {
    const { finance, supabase } = setup();
    finance.transactions.set([{ id: 't1', type: 'income', amount: 2000, title: 'Gate', apt_number: '101' }]);
    await finance.deleteTransaction('t1');
    expect(supabase.syncApartmentPaymentStatus).toHaveBeenCalledWith('101', finance.collections());
    expect(finance.incomeFor('101')).toBe(0);
  });
});
