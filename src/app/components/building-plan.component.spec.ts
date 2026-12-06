import { TestBed, ComponentFixture } from '@angular/core/testing';
import { BuildingPlanComponent } from './building-plan.component';
import { TranslationService } from '../services/translation.service';
import { Apartment, generateBuildingLayout } from '../models/building';
import { PaymentCollection } from '../models/payments';

const gate: PaymentCollection = { id: 1, name_key: 'collectionSlot1', amount: 2000, is_active: true, updated_at: new Date().toISOString() };
const cameras: PaymentCollection = { id: 2, name_key: 'collectionSlot2', amount: 1000, is_active: true, updated_at: new Date().toISOString() };

describe('BuildingPlanComponent payment checks', () => {
  let fixture: ComponentFixture<BuildingPlanComponent>;
  let t: TranslationService;
  const ground = generateBuildingLayout().filter(a => a.floor === 'Ground');
  const [fullyPaid, partlyPaid, unpaid] = ground.map(a => a.apt_number);

  function tile(aptNumber: string): HTMLButtonElement {
    return Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(b => b.childNodes[0]?.textContent?.trim() === aptNumber || b.textContent!.trim().startsWith(aptNumber))!;
  }

  const checks = (aptNumber: string) => Array.from(tile(aptNumber).querySelectorAll('span[title]'))
    .filter(s => s.textContent!.trim() === '✓')
    .map(s => s.getAttribute('title'));

  function open(aptNumber: string): string {
    tile(aptNumber).click();
    fixture.detectChanges();
    return (fixture.nativeElement.querySelector('.fixed') as HTMLElement).textContent!.replace(/\s+/g, ' ');
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [BuildingPlanComponent] });
    t = TestBed.inject(TranslationService);
    t.lang.set('en');
    fixture = TestBed.createComponent(BuildingPlanComponent);
    fixture.componentRef.setInput('apartments', ground as Apartment[]);
    fixture.componentRef.setInput('floor', 'Ground');
    fixture.componentRef.setInput('collections', [gate, cameras]);
    fixture.componentRef.setInput('paymentUrl', 'https://pay.example');
    fixture.componentRef.setInput('transactions', [
      { id: '1', type: 'income', amount: 3000, title: 'All', apt_number: fullyPaid },
      { id: '2', type: 'income', amount: 2400, title: 'Gate+', apt_number: partlyPaid },
      { id: '3', type: 'expense', amount: 5000, title: 'Not a payment', apt_number: unpaid },
    ]);
    fixture.detectChanges();
  });

  it('shows one coloured check per collection the apartment has covered', () => {
    expect(checks(fullyPaid)).toEqual(['Gate Access Fee', 'Building Cameras']);
    expect(checks(partlyPaid)).toEqual(['Gate Access Fee']);
    expect(checks(unpaid)).toEqual([]);
    const [gateBadge, camerasBadge] = Array.from(tile(fullyPaid).querySelectorAll('span[title]')) as HTMLElement[];
    expect(gateBadge.className).toContain('bg-emerald-500');
    expect(camerasBadge.className).toContain('bg-orange-500');
  });

  it('lists every collection status in the apartment modal with the remaining pay amount', () => {
    const modal = open(partlyPaid);
    expect(modal).toContain('Gate Access Fee ✓ Paid 2000 LE');
    expect(modal).toContain('Building Cameras Paid 400 of 1000 LE');
    expect(modal).toContain('Pay Maintenance (600 LE)');
  });

  it('shows unpaid amounts and hides the pay button for a fully paid apartment', () => {
    expect(open(unpaid)).toContain('Gate Access Fee Unpaid (2000 LE)');
    fixture.componentInstance.closeModal();
    fixture.detectChanges();
    expect(open(fullyPaid)).not.toContain('Pay Maintenance');
  });

  it('uses Arabic collection names when the language is Arabic', () => {
    t.lang.set('ar');
    fixture.detectChanges();
    expect(checks(fullyPaid)).toEqual(['رسم دخول البوابة', 'كاميرات المبنى']);
    expect(open(partlyPaid)).toContain('كاميرات المبنى تم دفع 400 من 1000 جنيه');
  });

  it('ignores inactive collections', () => {
    fixture.componentRef.setInput('collections', [gate, { ...cameras, is_active: false }]);
    fixture.detectChanges();
    expect(checks(partlyPaid)).toEqual(['Gate Access Fee']);
    expect(open(partlyPaid)).not.toContain('Pay Maintenance');
  });
});
