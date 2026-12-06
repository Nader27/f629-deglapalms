import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ManageFinanceComponent } from './manage-finance.component';
import { SupabaseService } from '../../services/supabase.service';
import { PaymentCollection } from '../../models/payments';

const gate: PaymentCollection = { id: 1, name_key: 'collectionSlot1', amount: 2000, is_active: true, updated_at: new Date().toISOString() };
const cameras: PaymentCollection = { id: 2, name_key: 'collectionSlot2', amount: 1000, is_active: true, updated_at: new Date().toISOString() };

describe('ManageFinanceComponent income auto-fill', () => {
  let fixture: ComponentFixture<ManageFinanceComponent>;
  let component: ManageFinanceComponent;
  let supabase: Record<string, ReturnType<typeof vi.fn>>;

  const el = () => fixture.nativeElement as HTMLElement;
  const aptInput = () => el().querySelector('input[placeholder="e.g. 305"]') as HTMLInputElement;
  const typeSelect = () => el().querySelector('select') as HTMLSelectElement;

  async function typeApartment(value: string) {
    aptInput().value = value;
    aptInput().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    supabase = {
      getPaymentCollections: vi.fn().mockResolvedValue([gate, cameras]),
      getTransactions: vi.fn().mockResolvedValue([
        { id: 't1', type: 'income', amount: 2000, title: 'Gate', apt_number: '101' },
        { id: 't2', type: 'income', amount: 3000, title: 'All', apt_number: '102' },
      ]),
      addTransaction: vi.fn(async (t: object) => ({ id: 'new', ...t })),
      syncApartmentPaymentStatus: vi.fn().mockResolvedValue({}),
      uploadReceipt: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [ManageFinanceComponent],
      providers: [provideRouter([]), { provide: SupabaseService, useValue: supabase }],
    }).compileComponents();

    fixture = TestBed.createComponent(ManageFinanceComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve));
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('fills the remaining amount and next collection title when an apartment is typed', async () => {
    await typeApartment('101');
    expect(component.form.amount).toBe(1000);
    expect(component.form.title).toBe('Building Cameras - Apt 101');
    expect(el().textContent).toContain('Remaining for this apartment: 1000 LE');
  });

  it('uses the full total for an apartment that has not paid anything', async () => {
    await typeApartment('305');
    expect(component.form.amount).toBe(3000);
    expect(component.form.title).toBe('Gate Access Fee - Apt 305');
  });

  it('leaves amount and title empty for a fully paid apartment', async () => {
    await typeApartment('102');
    expect(component.form.amount).toBeNull();
    expect(component.form.title).toBe('');
    expect(el().textContent).toContain('Remaining for this apartment: 0 LE');
  });

  it('re-fills when the apartment changes but never overwrites values the admin typed', async () => {
    await typeApartment('101');
    await typeApartment('305');
    expect(component.form.amount).toBe(3000);

    component.form.amount = 750;
    component.form.title = 'Custom';
    await typeApartment('101');
    expect(component.form.amount).toBe(750);
    expect(component.form.title).toBe('Custom');
  });

  it('clears the auto-filled values for an expense or an unknown apartment', async () => {
    await typeApartment('101');
    typeSelect().value = typeSelect().options[1].value;
    typeSelect().dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(component.form.type).toBe('expense');
    expect(component.form.amount).toBeNull();
    expect(component.form.title).toBe('');
    expect(el().textContent).not.toContain('Remaining for this apartment');

    component.form.type = 'income';
    await typeApartment('101');
    await typeApartment('');
    expect(component.form.amount).toBeNull();
    expect(component.remainingForForm()).toBeNull();
  });

  it('submits the auto-filled payment and resets the form for the next entry', async () => {
    await typeApartment('101');
    await component.submit();
    expect(supabase['addTransaction']).toHaveBeenCalledWith(expect.objectContaining({ amount: 1000, title: 'Building Cameras - Apt 101', apt_number: '101' }));
    expect(supabase['syncApartmentPaymentStatus']).toHaveBeenCalledWith('101', [gate, cameras]);
    expect(component.form).toEqual({ title: '', amount: null, type: 'income', apt_number: '' });

    await typeApartment('101');
    expect(component.form.amount).toBeNull();
  });
});
