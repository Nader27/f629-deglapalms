import { Component, OnDestroy, computed, effect, inject, signal } from '@angular/core';
import { GATES, gateNameAr } from '../../../models/gates';
import { SupabaseService } from '../../../services/supabase.service';
import { gateQrUrl } from './gate-utils';

@Component({
  selector: 'app-gate-qr-tab',
  standalone: true,
  template: `
    <div class="mb-6">
      <div class="flex gap-2 border-b border-slate-300">
        @for (gate of gates; track gate.id) {
          <button
            (click)="selectedGateId.set(gate.id)"
            [class.border-b-2]="selectedGateId() === gate.id"
            [class.border-indigo-600]="selectedGateId() === gate.id"
            [class.text-indigo-600]="selectedGateId() === gate.id"
            [class.text-slate-600]="selectedGateId() !== gate.id"
            class="px-4 py-3 font-semibold text-sm hover:text-indigo-600 transition"
          >
            {{ gate.name }} ({{ gate.nameAr }})
          </button>
        }
      </div>
    </div>
    <div class="max-w-md mx-auto text-center">
      <a class="mb-6 flex justify-center bg-slate-50 p-8 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-100 transition"
        [href]="qrUrl()" target="_blank" rel="noopener"
        [attr.data-gate-id]="selectedGateId()"
        title="Open gate page">
        <div class="qrcode-container"></div>
      </a>

      <div class="flex flex-col gap-3 mb-6">
        <div class="grid grid-cols-2 md:grid-cols-2 gap-3">
          <button
            (click)="downloadQR()"
            class="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-500 font-medium text-sm"
          >
            ⬇️ Download
          </button>
          <button
            (click)="printQR()"
            class="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-500 font-medium text-sm"
          >
            🖨️ Print
          </button>
        </div>
        <button
          (click)="openGate()"
          [disabled]="cooldownActive()"
          [class.opacity-50]="cooldownActive()"
          class="w-full px-4 py-3 bg-orange-600 text-white rounded-lg hover:bg-orange-500 font-medium text-sm disabled:cursor-not-allowed transition relative overflow-hidden"
        >
          @if (!cooldownActive()) {
            <span>🔓 Open Gate</span>
          } @else {
            <span class="flex items-center justify-center gap-2">⏱️ {{ cooldownSeconds() }}s</span>
          }
        </button>
        @if (openGateMessage(); as m) {
          <p class="text-sm text-center" [class.text-emerald-700]="m.ok" [class.text-red-600]="!m.ok">{{ m.text }}</p>
        }
      </div>
      <div class="p-4 bg-amber-50 border border-amber-200 rounded-lg text-left">
        <h3 class="font-semibold text-amber-900 text-sm mb-2">How to Use:</h3>
        <ol class="text-sm text-amber-800 space-y-1 list-decimal list-inside">
          <li>Download the QR code as PNG</li>
          <li>Print and display near the gate</li>
          <li>Residents scan to access the gate entry page</li>
          <li>They enter their PIN code to open the gate</li>
        </ol>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
    }

    .qrcode-container {
      display: flex;
      align-items: center;
      justify-content: center;
    }
  `]
})
export class GateQrTabComponent implements OnDestroy {
  private supabaseService = inject(SupabaseService);

  readonly gates = GATES;
  selectedGateId = signal<string>(GATES[0].id);
  selectedGate = computed(() => this.gates.find(g => g.id === this.selectedGateId()) ?? this.gates[0]);
  qrUrl = computed(() => gateQrUrl(this.selectedGateId()));

  cooldownActive = signal(false);
  cooldownSeconds = signal(0);
  openGateMessage = signal<{ ok: boolean; text: string } | null>(null);
  private cooldownInterval: ReturnType<typeof setInterval> | null = null;
  private renderToken = 0;

  constructor() {
    effect(() => {
      const gateId = this.selectedGateId();
      // Wait for the container to be rendered before drawing
      setTimeout(() => this.renderQR(gateId));
    });
  }

  ngOnDestroy() {
    if (this.cooldownInterval) clearInterval(this.cooldownInterval);
  }

  private container(gateId: string): Element | null {
    return document.querySelector(`[data-gate-id="${gateId}"] .qrcode-container`);
  }

  private async renderQR(gateId: string) {
    const container = this.container(gateId);
    if (!container) return;
    const token = ++this.renderToken;
    container.innerHTML = '';
    const gate = this.gates.find(g => g.id === gateId)!;
    try {
      const qrModule = await import('qrcode');
      const qrcode = (qrModule as unknown as { default?: typeof qrModule }).default ?? qrModule;
      const canvas = await qrcode.toCanvas(gateQrUrl(gateId), {
        width: 200,
        margin: 2,
        color: { dark: '#000000', light: '#FFFFFF' },
      });
      if (token !== this.renderToken) return;
      container.innerHTML = '';
      container.appendChild(canvas);
    } catch (err: unknown) {
      console.error(`Failed to generate QR code for ${gate.name}:`, err);
    }
  }

  async openGate() {
    if (this.cooldownActive()) return;
    const gateId = this.selectedGateId();

    this.cooldownActive.set(true);
    this.cooldownSeconds.set(10);
    this.openGateMessage.set(null);

    this.cooldownInterval = setInterval(() => {
      const current = this.cooldownSeconds();
      if (current > 1) {
        this.cooldownSeconds.set(current - 1);
      } else {
        this.cooldownActive.set(false);
        this.cooldownSeconds.set(0);
        if (this.cooldownInterval) clearInterval(this.cooldownInterval);
      }
    }, 1000);

    try {
      await this.supabaseService.adminOpenGate(gateId);
      this.openGateMessage.set({ ok: true, text: 'Open command sent to the gate.' });
    } catch (e: unknown) {
      this.openGateMessage.set({ ok: false, text: e instanceof Error ? e.message : 'Could not open the gate.' });
    }
  }

  downloadQR() {
    const gate = this.selectedGate();
    const qrCanvas = document.querySelector<HTMLCanvasElement>(`[data-gate-id="${gate.id}"] .qrcode-container canvas`);
    if (!qrCanvas) return;
    const finalCanvas = document.createElement('canvas');
    const ctx = finalCanvas.getContext('2d');
    if (!ctx) return;

    finalCanvas.width = 300;
    finalCanvas.height = 450;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);

    ctx.fillStyle = '#1F2937';
    ctx.font = 'bold 32px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('F629', finalCanvas.width / 2, 40);

    ctx.font = 'bold 20px Arial';
    ctx.fillText(gateNameAr(gate.id), finalCanvas.width / 2, 80);

    ctx.font = 'bold 16px Arial';
    ctx.fillText(gate.name, finalCanvas.width / 2, 110);

    ctx.strokeStyle = '#D1D5DB';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(20, 130);
    ctx.lineTo(finalCanvas.width - 20, 130);
    ctx.stroke();

    const qrSize = 200;
    ctx.drawImage(qrCanvas, (finalCanvas.width - qrSize) / 2, 150, qrSize, qrSize);

    ctx.fillStyle = '#4B5563';
    ctx.font = '12px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('Scan to access gate', finalCanvas.width / 2, 400);
    ctx.fillText(`ID: ${gate.id.substring(0, 8)}...`, finalCanvas.width / 2, 420);

    const link = document.createElement('a');
    link.href = finalCanvas.toDataURL('image/png');
    link.download = `F629-${gate.name.replace(/\s+/g, '-')}-QR-Code.png`;
    link.click();
  }

  printQR() {
    const gate = this.selectedGate();
    const container = document.querySelector(`[data-gate-id="${gate.id}"]`);
    if (!container) return;
    const printWindow = window.open('', '', 'height=800,width=600');
    if (!printWindow) return;
    printWindow.document.write(`
          <html>
            <head>
              <title>Print QR Code - ${gate.name}</title>
              <style>
                body { margin: 0; padding: 20px; font-family: Arial, sans-serif; text-align: center; }
                .gate-print { text-align: center; break-after: page; }
                .header { font-size: 32px; font-weight: bold; color: #1F2937; margin-bottom: 10px; }
                .gate-name-ar { font-size: 24px; font-weight: bold; color: #374151; margin-bottom: 5px; }
                .gate-name-en { font-size: 16px; color: #6B7280; margin-bottom: 15px; }
                .divider { border-top: 2px solid #D1D5DB; margin: 15px 0; }
                .qr-container { display: flex; justify-content: center; margin: 20px 0; }
                .instructions { font-size: 14px; color: #4B5563; margin-top: 20px; }
                @media print {
                  body { margin: 0; padding: 0; }
                  .no-print { display: none; }
                }
              </style>
            </head>
            <body>
              <div class="gate-print">
                <div class="header">F629</div>
                <div class="gate-name-ar">${gate.nameAr}</div>
                <div class="gate-name-en">${gate.name}</div>
                <div class="divider"></div>
                <div class="qr-container">
                  ${container.querySelector<HTMLCanvasElement>('.qrcode-container canvas')?.outerHTML || ''}
                </div>
                <div class="instructions">
                  <p>Scan this QR code with your phone to access the gate</p>
                  <p>Have your PIN code ready</p>
                  <p style="font-size: 12px; margin-top: 20px; color: #9CA3AF;">ID: ${gate.id}</p>
                </div>
              </div>
            </body>
          </html>
        `);
    printWindow.document.close();
    setTimeout(() => {
      printWindow.print();
      printWindow.close();
    }, 250);
  }
}
