import { SupabaseService } from './supabase.service';
import { PaymentCollection } from '../models/payments';

type Call = [string, unknown[]];

/** Records every chained call on a Supabase query builder and resolves to `result` when awaited. */
function queryMock(result: { data?: unknown; error?: unknown }) {
  const calls: Call[] = [];
  const builder: unknown = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'then') {
        return (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
          Promise.resolve({ data: null, error: null, ...result }).then(resolve, reject);
      }
      return (...args: unknown[]) => {
        calls.push([String(prop), args]);
        return builder;
      };
    },
  });
  return { builder, calls };
}

function serviceWith(...queries: ReturnType<typeof queryMock>[]) {
  const service = new SupabaseService();
  const from = vi.fn();
  queries.forEach(query => from.mockReturnValueOnce(query.builder));
  (service as unknown as { client: unknown }).client = { from };
  return { service, from };
}

const gate: PaymentCollection = { id: 1, name_en: 'Gate', name_ar: 'البوابة', amount: 2000, is_active: true };
const cameras: PaymentCollection = { id: 2, name_en: 'Building Cameras', name_ar: 'كاميرات المبنى', amount: 1000, is_active: true };

describe('SupabaseService', () => {
  describe('gate cards', () => {
    it('blocking a card also unassigns it', async () => {
      const query = queryMock({ data: { card_id: '0000000123', apt_number: null, is_blocked: true } });
      const { service, from } = serviceWith(query);

      const card = await service.setGateCardBlocked('123', true);

      expect(from).toHaveBeenCalledWith('gate_cards');
      expect(query.calls).toContainEqual(['update', [{ is_blocked: true, apt_number: null, staff_role: null }]]);
      expect(query.calls).toContainEqual(['eq', ['card_id', '0000000123']]);
      expect(card.is_blocked).toBe(true);
    });

    it('unblocking leaves the card unassigned', async () => {
      const query = queryMock({ data: { card_id: '0000000123', apt_number: null, is_blocked: false } });
      const { service } = serviceWith(query);

      await service.setGateCardBlocked('0000000123', false);

      expect(query.calls).toContainEqual(['update', [{ is_blocked: false, apt_number: null, staff_role: null }]]);
    });

    it('rejects invalid card numbers before calling the database', async () => {
      const { service, from } = serviceWith();
      await expect(service.setGateCardBlocked('12ab', true)).rejects.toThrow('1 to 10 digits');
      expect(from).not.toHaveBeenCalled();
    });

    it('surfaces database errors when blocking', async () => {
      const { service } = serviceWith(queryMock({ error: { message: 'denied' } }));
      await expect(service.setGateCardBlocked('1', true)).rejects.toEqual({ message: 'denied' });
    });

    it('public card query only returns assigned, unblocked cards with minimal columns', async () => {
      const query = queryMock({ data: [{ card_id: '0000000001', apt_number: '101' }] });
      const { service } = serviceWith(query);

      const cards = await service.getAssignedGateCards();

      expect(query.calls).toContainEqual(['select', ['card_id, apt_number']]);
      expect(query.calls).toContainEqual(['eq', ['is_blocked', false]]);
      expect(query.calls).toContainEqual(['not', ['apt_number', 'is', null]]);
      expect(cards).toHaveLength(1);
    });

    it('admin card query includes the blocked flag', async () => {
      const query = queryMock({ data: [] });
      const { service } = serviceWith(query);
      await service.getGateCards();
      expect(query.calls.find(([name]) => name === 'select')?.[1][0]).toContain('is_blocked');
      expect(query.calls.find(([name]) => name === 'select')?.[1][0]).toContain('staff_role');
    });

    it('assigning a key to staff stores the role and clears the apartment', async () => {
      const query = queryMock({ data: { card_id: '0000000007', apt_number: null, staff_role: 'security' } });
      const { service } = serviceWith(query);

      await service.updateGateCardAssignment('7', null, 'security');

      expect(query.calls).toContainEqual(['update', [{ apt_number: null, staff_role: 'security' }]]);
    });

    it('reassigning a staff key to an apartment clears the role', async () => {
      const query = queryMock({ data: { card_id: '0000000007', apt_number: '101', staff_role: null } });
      const { service } = serviceWith(query);

      await service.updateGateCardAssignment('7', '101');

      expect(query.calls).toContainEqual(['update', [{ apt_number: '101', staff_role: null }]]);
    });

    it('adds a new card directly to an admin holder', async () => {
      const query = queryMock({ data: { card_id: '0000000008', apt_number: null, staff_role: 'admin' } });
      const { service } = serviceWith(query);

      await service.addGateCard('101', '8', 'admin');

      expect(query.calls).toContainEqual(['insert', [{ apt_number: null, staff_role: 'admin', card_id: '0000000008' }]]);
    });

    it('CSV upsert sends holder and blocked state per card, never both a role and an apartment', async () => {
      const query = queryMock({ data: [] });
      const { service } = serviceWith(query);

      await service.upsertGateCards([
        { card_id: '1', apt_number: '101' },
        { card_id: '2', apt_number: '101', staff_role: 'security' },
        { card_id: '3', apt_number: '101', staff_role: 'admin', is_blocked: true },
      ]);

      expect(query.calls).toContainEqual(['upsert', [[
        { card_id: '0000000001', apt_number: '101', staff_role: null, is_blocked: false },
        { card_id: '0000000002', apt_number: null, staff_role: 'security', is_blocked: false },
        { card_id: '0000000003', apt_number: null, staff_role: null, is_blocked: true },
      ], { onConflict: 'card_id' }]]);
    });
  });

  describe('payment collections', () => {
    it('normalizes numeric amounts returned as strings', async () => {
      const query = queryMock({ data: [{ id: 1, name_en: 'Gate', name_ar: 'البوابة', amount: '2000.00', is_active: true }] });
      const { service, from } = serviceWith(query);

      const collections = await service.getPaymentCollections();

      expect(from).toHaveBeenCalledWith('payment_collections');
      expect(query.calls).toContainEqual(['order', ['id', { ascending: true }]]);
      expect(collections).toEqual([{ id: 1, name_en: 'Gate', name_ar: 'البوابة', amount: 2000, is_active: true, created_at: undefined, updated_at: undefined }]);
    });

    it('upserts trimmed names by slot id', async () => {
      const query = queryMock({ data: { ...cameras, amount: '1000' } });
      const { service } = serviceWith(query);

      const saved = await service.upsertPaymentCollection({ ...cameras, name_en: '  Building Cameras  ', name_ar: '  كاميرات المبنى  ' });

      expect(query.calls).toContainEqual(['upsert', [
        { id: 2, name_en: 'Building Cameras', name_ar: 'كاميرات المبنى', amount: 1000, is_active: true },
        { onConflict: 'id' },
      ]]);
      expect(saved.amount).toBe(1000);
    });

    it('deletes a collection by id', async () => {
      const query = queryMock({});
      const { service } = serviceWith(query);
      await service.deletePaymentCollection(3);
      expect(query.calls).toEqual([['delete', []], ['eq', ['id', 3]]]);
    });
  });

  describe('payment status sync', () => {
    it.each([
      [2000, false],
      [3000, true],
    ])('apartment with %i LE income has_paid=%s when Gate + Cameras are active', async (income, expected) => {
      const transactions = queryMock({ data: [{ amount: String(income - 500) }, { amount: 500 }] });
      const update = queryMock({ data: [{ apt_number: '101', has_paid: expected }] });
      const { service } = serviceWith(transactions, update);

      await service.syncApartmentPaymentStatus('101', [gate, cameras]);

      const patch = update.calls.find(([name]) => name === 'update')?.[1][0] as { has_paid: boolean };
      expect(patch.has_paid).toBe(expected);
    });
  });

  describe('settings', () => {
    it('no longer reads or writes maintenance_fee', async () => {
      const read = queryMock({ data: { payment_url: 'https://pay', whatsapp_url: null } });
      const write = queryMock({ data: [{ payment_url: 'https://pay', whatsapp_url: 'https://wa' }] });
      const { service } = serviceWith(read, write);

      expect(await service.getSettings()).toEqual({ payment_url: 'https://pay', whatsapp_url: null });
      await service.updateSettings({ payment_url: 'https://pay', whatsapp_url: 'https://wa' });

      expect(read.calls).toContainEqual(['select', ['payment_url, whatsapp_url']]);
      expect(write.calls).toContainEqual(['upsert', [{ id: true, payment_url: 'https://pay', whatsapp_url: 'https://wa' }, { onConflict: 'id' }]]);
    });
  });
});
