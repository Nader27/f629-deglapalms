import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ManageResidentsComponent } from './manage-residents.component';
import { SupabaseService } from '../../services/supabase.service';
import { NotificationService } from '../../services/notification.service';
import { FinanceService } from '../../services/finance.service';
import { Apartment } from '../../models/building';
import { PaymentCollection } from '../../models/payments';

const gate: PaymentCollection = { id: 1, name_en: 'Gate', name_ar: 'البوابة', amount: 2000, is_active: true };
const cameras: PaymentCollection = { id: 2, name_en: 'Building Cameras', name_ar: 'كاميرات المبنى', amount: 1000, is_active: true };

function apartment(apt_number: string, has_paid = false): Apartment {
  return { apt_number, floor: 'Ground', block: 'North', is_rented: false, has_paid };
}

describe('ManageResidentsComponent payment collections', () => {
  let fixture: ComponentFixture<ManageResidentsComponent>;
  let component: ManageResidentsComponent;
  let finance: FinanceService;
  let supabase: Record<string, ReturnType<typeof vi.fn>>;
  let notifications: Record<string, ReturnType<typeof vi.fn>>;
  let confirmSpy: ReturnType<typeof vi.spyOn>;

  const text = () => (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');

  beforeEach(async () => {
    supabase = {
      getApartments: vi.fn().mockResolvedValue([apartment('101', true), apartment('102'), apartment('103')]),
      getAssignedGateCards: vi.fn().mockResolvedValue([]),
      getInfoApprovals: vi.fn().mockResolvedValue([]),
      getTransactions: vi.fn().mockResolvedValue([
        { id: 't1', type: 'income', amount: 2000, title: 'Gate', apt_number: '101' },
        { id: 't2', type: 'income', amount: 2500, title: 'Gate + part', apt_number: '102' },
      ]),
      getPaymentCollections: vi.fn().mockResolvedValue([gate, cameras]),
      getSettings: vi.fn().mockResolvedValue({ payment_url: '', whatsapp_url: '' }),
      updateApartment: vi.fn(async (apt: string, patch: Partial<Apartment>) => ({ ...apartment(apt), ...patch })),
      upsertPaymentCollection: vi.fn(async (c: PaymentCollection & { saved?: boolean }) => {
        const { saved, ...collection } = c;
        return collection;
      }),
      deletePaymentCollection: vi.fn().mockResolvedValue(undefined),
      addTransaction: vi.fn(async (t: object) => ({ id: 'new', ...t })),
      syncApartmentPaymentStatus: vi.fn().mockResolvedValue({}),
      uploadReceipt: vi.fn(),
    };
    notifications = {
      requestNotificationPermission: vi.fn().mockResolvedValue(true),
      subscribeToApprovalRequests: vi.fn(),
      unsubscribeFromApprovalRequests: vi.fn(),
    };
    confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    await TestBed.configureTestingModule({
      imports: [ManageResidentsComponent],
      providers: [
        provideRouter([]),
        { provide: SupabaseService, useValue: supabase },
        { provide: NotificationService, useValue: notifications },
      ],
    }).compileComponents();

    finance = TestBed.inject(FinanceService);
    fixture = TestBed.createComponent(ManageResidentsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve));
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => confirmSpy.mockRestore());

  it('loads the collections into editable rows and summarises all fees in the header', () => {
    expect(component.collectionForms().map(f => [f.id, f.name_en, f.saved])).toEqual([[1, 'Gate', true], [2, 'Building Cameras', true]]);
    expect(text()).toContain('Payment collections (2 / 3)');
    expect(text()).toContain('Per apartment: Gate 2000 LE · Building Cameras 1000 LE (total 3000 LE)');
  });

  it('only shows Delete on the last collection row', () => {
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')).map(b => (b as HTMLButtonElement).textContent!.trim());
    expect(buttons.filter(b => b === 'Delete')).toHaveLength(1);
  });

  it('shows paid / unpaid stats per collection using the waterfall', () => {
    expect(component.stats().collections.map(s => [s.collection.name_en, s.paid, s.unpaid])).toEqual([
      ['Gate', 2, 1],
      ['Building Cameras', 0, 3],
    ]);
    expect(text()).toContain('Gate (2000 LE)');
    expect(text()).toContain('Building Cameras (1000 LE)');
  });

  it('syncs has_paid on load so apartments are only fully paid once all collections are covered', () => {
    expect(supabase['updateApartment']).toHaveBeenCalledWith('101', { has_paid: false });
    expect(supabase['updateApartment']).toHaveBeenCalledTimes(1);
  });

  it('renders a status per collection and the remaining amount in the directory', () => {
    expect(component.statusesFor(apartment('102')).map(s => [s.paid, s.covered])).toEqual([[true, 2000], [false, 500]]);
    const row = Array.from(fixture.nativeElement.querySelectorAll('details tbody tr') as NodeListOf<HTMLTableRowElement>)
      .find(r => r.cells[0].textContent!.trim() === '102')!;
    const cells = Array.from(row.cells).map(c => c.textContent!.trim());
    expect(cells).toContain('Paid');
    expect(cells).toContain('Partial 500 LE');
    expect(cells).toContain('500 LE');
  });

  it('caps new collections at three slots', () => {
    component.startCollection();
    fixture.detectChanges();
    expect(component.collectionForms().map(f => f.id)).toEqual([1, 2, 3]);
    expect(component.collectionForms()[2].saved).toBe(false);
    const startButton = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(b => b.textContent!.includes('Start new collection'))!;
    expect(startButton.disabled).toBe(true);

    component.startCollection();
    expect(component.collectionForms()).toHaveLength(3);
  });

  it('rejects a collection without both names or with a negative amount', async () => {
    component.startCollection();
    const draft = component.collectionForms()[2];
    await component.saveCollection({ ...draft, name_en: 'Elevator', name_ar: '', amount: 500 });
    expect(component.collectionError()).toContain('Arabic name');
    await component.saveCollection({ ...draft, name_en: 'Elevator', name_ar: 'المصعد', amount: -1 });
    expect(component.collectionError()).toContain('non-negative amount');
    expect(supabase['upsertPaymentCollection']).not.toHaveBeenCalled();
  });

  it('creates a third collection and updates finance + paid flags', async () => {
    component.startCollection();
    const draft = { ...component.collectionForms()[2], name_en: 'Elevator', name_ar: 'المصعد', amount: '500' as unknown as number };
    await component.saveCollection(draft);

    expect(supabase['upsertPaymentCollection']).toHaveBeenCalledWith(expect.objectContaining({ id: 3, amount: 500 }));
    expect(finance.collections().map(c => c.id)).toEqual([1, 2, 3]);
    expect(finance.totalDue()).toBe(3500);
    expect(component.collectionForms()[2].saved).toBe(true);
  });

  it('renaming the first collection updates the header in place', async () => {
    await component.saveCollection({ ...component.collectionForms()[0], name_en: 'Custom Gate', name_ar: 'بوابة مخصصة' });
    fixture.detectChanges();
    expect(finance.collections()[0].name_en).toBe('Custom Gate');
    expect(text()).toContain('2000 LE');
  });

  it('marks an apartment paid when a collection is deactivated and the rest are covered', async () => {
    supabase['updateApartment'].mockClear();
    await component.saveCollection({ ...component.collectionForms()[1], is_active: false });
    expect(finance.activeCollections().map(c => c.id)).toEqual([1]);
    expect(supabase['updateApartment']).toHaveBeenCalledWith('101', { has_paid: true });
    expect(supabase['updateApartment']).toHaveBeenCalledWith('102', { has_paid: true });
  });

  it('discards an unsaved draft without touching the database', async () => {
    component.startCollection();
    await component.deleteCollection(component.collectionForms()[2]);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(supabase['deletePaymentCollection']).not.toHaveBeenCalled();
    expect(component.collectionForms()).toHaveLength(2);
  });

  it('deletes a saved collection after confirmation', async () => {
    await component.deleteCollection(component.collectionForms()[1]);
    expect(supabase['deletePaymentCollection']).toHaveBeenCalledWith(2);
    expect(finance.collections().map(c => c.id)).toEqual([1]);
  });

  it('keeps a saved collection when deletion is cancelled', async () => {
    confirmSpy.mockReturnValue(false);
    await component.deleteCollection(component.collectionForms()[1]);
    expect(supabase['deletePaymentCollection']).not.toHaveBeenCalled();
    expect(component.collectionForms()).toHaveLength(2);
  });

  it('shows the save error message when the database rejects the change', async () => {
    supabase['upsertPaymentCollection'].mockRejectedValueOnce({ message: 'violates row-level security' });
    await component.saveCollection(component.collectionForms()[0]);
    expect(component.collectionError()).toBe('violates row-level security');
    expect(component.collectionAction()).toBeNull();
  });

  describe('add transaction auto-fill', () => {
    it('fills the remaining amount and names the next unpaid collection', () => {
      component.openTransaction(apartment('101'));
      expect(component.transactionForm).toEqual({ title: 'Building Cameras - Apt 101', amount: 1000, type: 'income' });
    });

    it('fills only the outstanding part of a partially paid collection', () => {
      component.openTransaction(apartment('102'));
      expect(component.transactionForm.amount).toBe(500);
      expect(component.transactionForm.title).toBe('Building Cameras - Apt 102');
    });

    it('starts from the first collection for an apartment with no payments', () => {
      component.openTransaction(apartment('103'));
      fixture.detectChanges();
      expect(component.transactionForm).toEqual({ title: 'Gate - Apt 103', amount: 3000, type: 'income' });
      expect(text()).toContain('Remaining: 3000 LE');
    });

    it('leaves the amount empty for a fully paid apartment', () => {
      finance.transactions.update(list => [...list, { type: 'income', amount: 1000, title: 'Cameras', apt_number: '101' }]);
      component.openTransaction(apartment('101'));
      expect(component.transactionForm.amount).toBeNull();
      expect(component.transactionForm.title).toBe('Maintenance - Apt 101');
    });

    it('saving the auto-filled payment completes the apartment and flips has_paid', async () => {
      const apt = component.apartments().find(a => a.apt_number === '101')!;
      component.openTransaction(apt);
      supabase['updateApartment'].mockClear();
      await component.saveTransaction(apt);

      expect(supabase['addTransaction']).toHaveBeenCalledWith(expect.objectContaining({ amount: 1000, apt_number: '101', type: 'income' }));
      expect(finance.remainingFor('101')).toBe(0);
      expect(supabase['updateApartment']).toHaveBeenCalledWith('101', { has_paid: true });
      expect(component.transactionTarget()).toBeNull();
    });
  });
});
