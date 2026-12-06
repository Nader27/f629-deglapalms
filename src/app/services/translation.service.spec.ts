import { TranslationService } from './translation.service';

const NEW_KEYS = ['feesPerApartment', 'totalDue', 'remainingAmount', 'partialPaid', 'paymentProgress', 'paidOf', 'paid', 'unpaid', 'payMaintenance'];

describe('TranslationService payment strings', () => {
  let t: TranslationService;

  beforeEach(() => {
    t = new TranslationService();
  });

  it.each(NEW_KEYS)('"%s" is translated in both English and Arabic', key => {
    t.lang.set('en');
    const en = t.t(key);
    t.lang.set('ar');
    const ar = t.t(key);
    expect(en).not.toBe(key);
    expect(ar).not.toBe(key);
    expect(ar).not.toBe(en);
  });

  it('fills placeholders in both languages', () => {
    t.lang.set('en');
    expect(t.t('partialPaid', { paid: 500, amount: 1000 })).toBe('Paid 500 of 1000 LE');
    expect(t.t('remainingAmount', { amount: 1000 })).toBe('Remaining 1000 LE');
    t.lang.set('ar');
    expect(t.t('partialPaid', { paid: 500, amount: 1000 })).toBe('تم دفع 500 من 1000 جنيه');
    expect(t.t('feesPerApartment', { fees: 'البوابة 2000' })).toContain('البوابة 2000');
  });

  it('removed the old single maintenance fee string', () => {
    t.lang.set('en');
    expect(t.t('maintenanceFee')).toBe('maintenanceFee');
  });
});
