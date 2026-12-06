import { PaymentCollection, collectionStatuses, isFullyPaid, nextUnpaidCollection, remainingAmount } from './payments';

const gate: PaymentCollection = { id: 1, name_key: 'collectionSlot1', amount: 2000, is_active: true, updated_at: new Date().toISOString() };
const cameras: PaymentCollection = { id: 2, name_key: 'collectionSlot2', amount: 1000, is_active: true, updated_at: new Date().toISOString() };

describe('payment collections waterfall', () => {
  it('earns the first check from the first amount and the second only from the full amount', () => {
    expect(collectionStatuses(2000, [cameras, gate]).map(s => s.paid)).toEqual([true, false]);
    expect(collectionStatuses(2999, [gate, cameras]).map(s => s.paid)).toEqual([true, false]);
    expect(collectionStatuses(3000, [gate, cameras]).map(s => s.paid)).toEqual([true, true]);
  });

  it('reports the covered part of a partially paid collection', () => {
    expect(collectionStatuses(2500, [gate, cameras]).map(s => s.covered)).toEqual([2000, 500]);
    expect(collectionStatuses(1500, [gate, cameras]).map(s => s.covered)).toEqual([1500, 0]);
  });

  it('auto-fill remaining amount is the unpaid total and never negative', () => {
    expect(remainingAmount(0, [gate, cameras])).toBe(3000);
    expect(remainingAmount(2000, [gate, cameras])).toBe(1000);
    expect(remainingAmount(3500, [gate, cameras])).toBe(0);
    expect(nextUnpaidCollection(2000, [gate, cameras])?.id).toBe(2);
    expect(nextUnpaidCollection(3000, [gate, cameras])).toBeNull();
  });

  it('skips inactive collections', () => {
    const inactiveCameras = { ...cameras, is_active: false };
    expect(collectionStatuses(2000, [gate, inactiveCameras]).length).toBe(1);
    expect(remainingAmount(2000, [gate, inactiveCameras])).toBe(0);
    expect(isFullyPaid(2000, [gate, inactiveCameras])).toBe(true);
    expect(isFullyPaid(5000, [inactiveCameras])).toBe(false);
  });
});
