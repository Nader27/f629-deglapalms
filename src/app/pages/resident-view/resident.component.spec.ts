import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ResidentComponent } from './resident.component';
import { SupabaseService } from '../../services/supabase.service';
import { TranslationService } from '../../services/translation.service';
import { generateBuildingLayout } from '../../models/building';
import { PaymentCollection } from '../../models/payments';

const gate: PaymentCollection = { id: 1, name_key: 'collectionSlot1', amount: 2000, is_active: true };
const cameras: PaymentCollection = { id: 2, name_key: 'collectionSlot2', amount: 1000, is_active: true };

describe('ResidentComponent payment progress', () => {
  let fixture: ComponentFixture<ResidentComponent>;
  let component: ResidentComponent;
  let t: TranslationService;
  let supabase: Record<string, ReturnType<typeof vi.fn>>;
  const total = generateBuildingLayout().length;
  const [a, b, c] = generateBuildingLayout().map(apt => apt.apt_number);

  const text = () => (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');

  beforeEach(async () => {
    supabase = {
      getApartments: vi.fn().mockResolvedValue([]),
      getAssignedGateCards: vi.fn().mockResolvedValue([{ card_id: '0000000001', apt_number: a }]),
      getGateCards: vi.fn(),
      getTransactions: vi.fn().mockResolvedValue([
        { id: '1', type: 'income', amount: 3000, title: 'All', apt_number: a },
        { id: '2', type: 'income', amount: 2000, title: 'Gate', apt_number: b },
        { id: '3', type: 'income', amount: 1500, title: 'Part', apt_number: c },
      ]),
      getPaymentCollections: vi.fn().mockResolvedValue([gate, cameras]),
      getSettings: vi.fn().mockResolvedValue({ payment_url: '', whatsapp_url: '' }),
    };

    await TestBed.configureTestingModule({
      imports: [ResidentComponent],
      providers: [provideRouter([]), { provide: SupabaseService, useValue: supabase }],
    }).compileComponents();

    t = TestBed.inject(TranslationService);
    t.lang.set('en');
    fixture = TestBed.createComponent(ResidentComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve));
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('computes a separate progress bar per active collection', () => {
    expect(component.progress().map(p => [p.collection.name_key, p.paid, p.total])).toEqual([
      ['collectionSlot1', 2, total],
      ['collectionSlot2', 1, total],
    ]);
    const bars = fixture.nativeElement.querySelectorAll('.h-2 > div') as NodeListOf<HTMLElement>;
    expect(bars).toHaveLength(2);
    expect(bars[0].className).toContain('bg-emerald-500');
    expect(bars[1].className).toContain('bg-orange-500');
    expect(bars[0].style.width).toBe(`${Math.round((2 / total) * 100)}%`);
    expect(text()).toContain(`2 / ${total} paid`);
    expect(text()).toContain(`1 / ${total} paid`);
  });

  it('shows the fees summary and legend in English', () => {
    expect(text()).toContain('Per apartment: Gate Access Fee 2000 LE · Building Cameras 1000 LE · Total 3000 LE');
    expect(text()).toContain('Paid Gate Access Fee');
    expect(text()).toContain('Paid Building Cameras');
  });

  it('switches collection names, summary and progress labels to Arabic', () => {
    t.lang.set('ar');
    fixture.detectChanges();
    expect(text()).toContain('المطلوب من كل شقة: رسم دخول البوابة 2000 LE · كاميرات المبنى 1000 LE · الإجمالي 3000 جنيه');
    expect(text()).toContain(`2 من ${total} تم السداد`);
    expect(fixture.nativeElement.querySelector('[dir]').getAttribute('dir')).toBe('rtl');
  });

  it('hides the bar for a deactivated collection', () => {
    component.finance.setCollections([gate, { ...cameras, is_active: false }]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.h-2 > div')).toHaveLength(1);
    expect(text()).toContain('Per apartment: Gate Access Fee 2000 LE');
    expect(text()).not.toContain('Total 3000');
  });

  it('only loads assigned, non-blocked gate cards for residents', () => {
    expect(supabase['getAssignedGateCards']).toHaveBeenCalled();
    expect(supabase['getGateCards']).not.toHaveBeenCalled();
    expect(component.gateCards()).toHaveLength(1);
  });

  it('still renders when gate cards cannot be loaded (e.g. migration not yet applied)', async () => {
    supabase['getAssignedGateCards'].mockRejectedValueOnce(new Error('column is_blocked does not exist'));
    await component.loadGateCards();
    expect(component.gateCards()).toEqual([]);
  });
});
