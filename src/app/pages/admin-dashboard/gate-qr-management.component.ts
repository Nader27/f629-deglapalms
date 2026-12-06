import { Component, OnInit, inject, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { signal } from '@angular/core';
import * as qrcode from 'qrcode';

import { TranslationService } from '../../services/translation.service';
import { RouterLink } from '@angular/router';

interface Gate {
  id: string;
  name: string;
  name_ar: string;
  qr_url: string;
  created_at: string;
}

interface AuditLog {
  id: string;
  gate_id: string;
  event_type: 'pin_access' | 'manual_open' | 'denied';
  pin_id?: string;
  accessed_at: string;
  success: boolean;
  visitor_name?: string;
}

@Component({
  selector: 'app-gate-qr-management',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="min-h-screen bg-slate-100 p-6">
      <div class="max-w-6xl mx-auto">
        <!-- Header -->
        <header class="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 class="text-2xl font-bold text-slate-800">Gate Control</h1>
            <p class="text-slate-500 text-sm">PIN Management, Audit Log, QR Codes for the Front and Back Gates</p>
          </div>
          <nav class="flex gap-2">
            <a routerLink="/admin/residents" class="px-4 py-2 rounded-lg bg-slate-800 text-white text-sm hover:bg-slate-700">← Residents</a>
            <a routerLink="/admin/gate-cards" class="px-4 py-2 rounded-lg bg-white border border-slate-300 text-sm hover:bg-slate-50">Gate Cards →</a>
          </nav>
        </header>

        <!-- Gate Tabs -->
        <div class="mb-6">
          <div class="flex gap-2 border-b border-slate-300">
            <button 
              *ngFor="let gate of gates()"
              (click)="selectedGateId.set(gate.id)"
              [class.border-b-2]="selectedGateId() === gate.id"
              [class.border-indigo-600]="selectedGateId() === gate.id"
              [class.text-indigo-600]="selectedGateId() === gate.id"
              [class.text-slate-600]="selectedGateId() !== gate.id"
              class="px-4 py-3 font-semibold text-sm hover:text-indigo-600 transition"
            >
              {{ gate.name }} ({{ gate.name_ar }})
            </button>
          </div>
        </div>

        <!-- Sub-tabs: QR Management, PIN Management, Audit Log -->
        <div class="mb-6">
          <div class="flex gap-2 border-b border-slate-200 bg-white rounded-t-lg">
            <button 
              (click)="activeTab.set('qr')"
              [class.border-b-2]="activeTab() === 'qr'"
              [class.border-indigo-600]="activeTab() === 'qr'"
              [class.text-indigo-600]="activeTab() === 'qr'"
              [class.text-slate-600]="activeTab() !== 'qr'"
              class="px-4 py-3 font-semibold text-sm hover:text-indigo-600 transition"
            >
              QR Code
            </button>
            <button 
              (click)="activeTab.set('pins')"
              [class.border-b-2]="activeTab() === 'pins'"
              [class.border-indigo-600]="activeTab() === 'pins'"
              [class.text-indigo-600]="activeTab() === 'pins'"
              [class.text-slate-600]="activeTab() !== 'pins'"
              class="px-4 py-3 font-semibold text-sm hover:text-indigo-600 transition"
            >
              PIN Management
            </button>
            <button 
              (click)="activeTab.set('audit')"
              [class.border-b-2]="activeTab() === 'audit'"
              [class.border-indigo-600]="activeTab() === 'audit'"
              [class.text-indigo-600]="activeTab() === 'audit'"
              [class.text-slate-600]="activeTab() !== 'audit'"
              class="px-4 py-3 font-semibold text-sm hover:text-indigo-600 transition"
            >
              Audit Log
            </button>
          </div>
        </div>

        <!-- Tab Content -->
        <div class="bg-white rounded-b-lg shadow-sm border border-slate-200 p-6">
          <!-- QR Code Tab -->
          <div *ngIf="activeTab() === 'qr'">
            <div class="max-w-md mx-auto text-center">
              <div class="mb-6">
                <h2 class="text-xl font-bold text-slate-800 mb-2">{{ selectedGate()?.name }}</h2>
                <p class="text-sm text-slate-500">{{ selectedGate()?.name_ar }}</p>
              </div>

              <!-- QR Code Container -->
              <div class="mb-6 flex justify-center bg-slate-50 p-6 rounded-lg border border-slate-200" [attr.data-gate-id]="selectedGateId()">
                <div class="qrcode-container"></div>
              </div>

              <!-- QR URL -->
              <div class="mb-6 p-3 bg-blue-50 border border-blue-200 rounded-lg text-left">
                <p class="text-xs text-slate-600 mb-1">QR Code URL:</p>
                <p class="text-sm font-mono text-blue-700 break-all">{{ qrCodeUrl(selectedGateId()) }}</p>
              </div>

              <!-- Action Buttons -->
              <div class="flex gap-3">
                <button
                  (click)="downloadQR(selectedGateId(), selectedGate()?.name || '', selectedGate()?.name_ar || '')"
                  class="flex-1 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-500 font-medium text-sm"
                >
                  ⬇️ Download PNG
                </button>
                <button
                  (click)="printQR(selectedGateId(), selectedGate()?.name || '')"
                  class="flex-1 px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-500 font-medium text-sm"
                >
                  🖨️ Print
                </button>
              </div>

              <!-- Instructions -->
              <div class="mt-6 p-4 bg-amber-50 border border-amber-200 rounded-lg text-left">
                <h3 class="font-semibold text-amber-900 text-sm mb-2">How to Use:</h3>
                <ol class="text-sm text-amber-800 space-y-1 list-decimal list-inside">
                  <li>Download the QR code as PNG</li>
                  <li>Print and display near the gate</li>
                  <li>Residents scan to access the gate entry page</li>
                  <li>They enter their PIN code to open the gate</li>
                </ol>
              </div>
            </div>
          </div>

          <!-- PIN Management Tab -->
          <div *ngIf="activeTab() === 'pins'" class="max-w-2xl">
            <div class="mb-4">
              <h3 class="text-lg font-semibold text-slate-800 mb-2">PIN Codes for {{ selectedGate()?.name }}</h3>
              <p class="text-sm text-slate-600">View and manage visitor PIN codes that grant temporary access to this gate.</p>
            </div>

            <!-- PIN List -->
            <div class="border border-slate-200 rounded-lg overflow-hidden">
              <table class="w-full text-sm">
                <thead class="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">PIN Code</th>
                    <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Assigned To</th>
                    <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Expires</th>
                    <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Uses Remaining</th>
                    <th class="text-right px-4 py-3 text-xs text-slate-600 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr class="border-b border-slate-100 hover:bg-slate-50">
                    <td class="px-4 py-3 font-mono font-semibold text-slate-800">123456</td>
                    <td class="px-4 py-3 text-slate-700">John Doe - Apt 101</td>
                    <td class="px-4 py-3 text-slate-700">2025-01-15</td>
                    <td class="px-4 py-3 text-slate-700">5 / 10</td>
                    <td class="px-4 py-3 text-right"><span class="px-2 py-1 rounded text-xs font-medium bg-emerald-100 text-emerald-700">Active</span></td>
                  </tr>
                  <tr class="border-b border-slate-100 hover:bg-slate-50">
                    <td class="px-4 py-3 font-mono font-semibold text-slate-800">654321</td>
                    <td class="px-4 py-3 text-slate-700">Jane Smith - Apt 202</td>
                    <td class="px-4 py-3 text-slate-700">2025-01-20</td>
                    <td class="px-4 py-3 text-slate-700">0 / 3</td>
                    <td class="px-4 py-3 text-right"><span class="px-2 py-1 rounded text-xs font-medium bg-slate-100 text-slate-600">Used Up</span></td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p class="mt-4 text-xs text-slate-500">PIN codes are managed through visitor invitations. Create new codes via the residents' visitor invitation requests.</p>
          </div>

          <!-- Audit Log Tab -->
          <div *ngIf="activeTab() === 'audit'" class="max-w-4xl">
            <div class="mb-4">
              <h3 class="text-lg font-semibold text-slate-800 mb-2">Access Log for {{ selectedGate()?.name }}</h3>
              <p class="text-sm text-slate-600">View all gate access attempts and manual opens.</p>
            </div>

            <!-- Filter -->
            <div class="mb-4 flex gap-3">
              <select class="px-3 py-2 rounded-lg border border-slate-300 text-sm">
                <option>All Events</option>
                <option>PIN Access</option>
                <option>Manual Open</option>
                <option>Denied</option>
              </select>
              <input type="date" class="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>

            <!-- Audit Log Table -->
            <div class="border border-slate-200 rounded-lg overflow-hidden">
              <table class="w-full text-sm">
                <thead class="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Timestamp</th>
                    <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Event Type</th>
                    <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">PIN / Method</th>
                    <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Visitor / User</th>
                    <th class="text-right px-4 py-3 text-xs text-slate-600 font-semibold">Result</th>
                  </tr>
                </thead>
                <tbody>
                  <tr class="border-b border-slate-100 hover:bg-slate-50">
                    <td class="px-4 py-3 text-slate-700">2025-01-10 14:30:22</td>
                    <td class="px-4 py-3"><span class="px-2 py-1 rounded text-xs font-medium bg-blue-100 text-blue-700">PIN Access</span></td>
                    <td class="px-4 py-3 font-mono text-slate-800">123456</td>
                    <td class="px-4 py-3 text-slate-700">John Doe</td>
                    <td class="px-4 py-3 text-right"><span class="px-2 py-1 rounded text-xs font-medium bg-emerald-100 text-emerald-700">✓ Granted</span></td>
                  </tr>
                  <tr class="border-b border-slate-100 hover:bg-slate-50">
                    <td class="px-4 py-3 text-slate-700">2025-01-10 10:15:45</td>
                    <td class="px-4 py-3"><span class="px-2 py-1 rounded text-xs font-medium bg-purple-100 text-purple-700">Manual Open</span></td>
                    <td class="px-4 py-3">Admin panel</td>
                    <td class="px-4 py-3 text-slate-700">Admin User</td>
                    <td class="px-4 py-3 text-right"><span class="px-2 py-1 rounded text-xs font-medium bg-emerald-100 text-emerald-700">✓ Granted</span></td>
                  </tr>
                  <tr class="border-b border-slate-100 hover:bg-slate-50">
                    <td class="px-4 py-3 text-slate-700">2025-01-09 18:42:00</td>
                    <td class="px-4 py-3"><span class="px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-700">Denied</span></td>
                    <td class="px-4 py-3 font-mono text-slate-800">999999</td>
                    <td class="px-4 py-3 text-slate-700">Unknown</td>
                    <td class="px-4 py-3 text-right"><span class="px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-700">✗ Invalid PIN</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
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
    
    @media print {
      .no-print {
        display: none;
      }
    }
  `]
})
export class GateQrManagementComponent implements OnInit {
  private translationService = inject(TranslationService);

  // State
  gates = signal<Gate[]>([]);
  selectedGateId = signal<string>('');
  activeTab = signal<'qr' | 'pins' | 'audit'>('qr');
  isLoading = signal(true);
  error = signal<string | null>(null);

  selectedGate = computed(() => {
    const gateId = this.selectedGateId();
    return this.gates().find(g => g.id === gateId) || this.gates()[0] || null;
  });

  ngOnInit() {
    this.loadGates();
  }

  private async loadGates() {
    try {
      this.isLoading.set(true);
      this.error.set(null);

      // Hardcoded gates with Arabic names
      const mockGates: Gate[] = [
        {
          id: '613bc93a-4c52-43fe-84d1-86f90bccf2a9',
          name: 'Front Gate',
          name_ar: 'البوابة الأمامية',
          qr_url: `${this.getBaseUrl()}/gate/613bc93a-4c52-43fe-84d1-86f90bccf2a9`,
          created_at: new Date().toISOString()
        },
        {
          id: '018d7e29-4402-4ded-86f5-b5ca2a5052cf',
          name: 'Back Gate',
          name_ar: 'البوابة الخلفية',
          qr_url: `${this.getBaseUrl()}/gate/018d7e29-4402-4ded-86f5-b5ca2a5052cf`,
          created_at: new Date().toISOString()
        }
      ];

      this.gates.set(mockGates);
      
      // Set the first gate as selected
      if (mockGates.length > 0) {
        this.selectedGateId.set(mockGates[0].id);
      }

      // Generate QR codes after gates are loaded
      setTimeout(() => {
        this.generateQRCodes();
      }, 100);
    } catch (err: any) {
      this.error.set(err.message || 'Failed to load gates');
    } finally {
      this.isLoading.set(false);
    }
  }

  private generateQRCodes() {
    for (const gate of this.gates()) {
      const container = document.querySelector(`[data-gate-id="${gate.id}"] .qrcode-container`);
      if (container) {
        // Clear previous QR code
        container.innerHTML = '';

        // Generate QR code
        qrcode.toCanvas(gate.qr_url, {
          width: 200,
          margin: 2,
          color: { dark: '#000000', light: '#FFFFFF' }
        }).then((canvas: HTMLCanvasElement) => {
          container.appendChild(canvas);
        }).catch((err: any) => {
          console.error(`Failed to generate QR code for ${gate.name}:`, err);
          this.error.set(`Failed to generate QR code for ${gate.name}`);
        });
      }
    }
  }

  qrCodeUrl(gateId: string): string {
    return `${this.getBaseUrl()}/gate/${gateId}`;
  }

  private getBaseUrl(): string {
    if (typeof window !== 'undefined') {
      return `${window.location.protocol}//${window.location.host}`;
    }
    return 'http://localhost:4000';
  }

  downloadQR(gateId: string, gateName: string, gateNameAr: string) {
    const container = document.querySelector(`[data-gate-id="${gateId}"] .qrcode-container canvas`) as HTMLCanvasElement;
    if (container) {
      // Create a canvas with the QR code and F629 header
      const qrCanvas = container as HTMLCanvasElement;
      const finalCanvas = document.createElement('canvas');
      const ctx = finalCanvas.getContext('2d');
      if (!ctx) return;

      // Set canvas size: 300x450 (200px QR + 250px for header and spacing)
      finalCanvas.width = 300;
      finalCanvas.height = 450;

      // Fill white background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);

      // Draw header
      ctx.fillStyle = '#1F2937';
      ctx.font = 'bold 32px Arial';
      ctx.textAlign = 'center';
      ctx.fillText('F629', finalCanvas.width / 2, 40);

      // Draw Arabic gate name
      ctx.font = 'bold 20px Arial';
      ctx.fillText(gateNameAr, finalCanvas.width / 2, 80);

      // Draw English gate name
      ctx.font = 'bold 16px Arial';
      ctx.fillText(gateName, finalCanvas.width / 2, 110);

      // Draw border line
      ctx.strokeStyle = '#D1D5DB';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(20, 130);
      ctx.lineTo(finalCanvas.width - 20, 130);
      ctx.stroke();

      // Draw QR code centered
      const qrSize = 200;
      const qrX = (finalCanvas.width - qrSize) / 2;
      const qrY = 150;
      ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

      // Draw instructions
      ctx.fillStyle = '#4B5563';
      ctx.font = '12px Arial';
      ctx.textAlign = 'center';
      ctx.fillText('Scan to access gate', finalCanvas.width / 2, 400);
      ctx.fillText(`ID: ${gateId.substring(0, 8)}...`, finalCanvas.width / 2, 420);

      // Download
      const link = document.createElement('a');
      link.href = finalCanvas.toDataURL('image/png');
      link.download = `F629-${gateName.replace(/\s+/g, '-')}-QR-Code.png`;
      link.click();
    }
  }

  printQR(gateId: string, gateName: string) {
    const gate = this.selectedGate();
    if (!gate) return;

    const container = document.querySelector(`[data-gate-id="${gateId}"]`) as HTMLElement;
    if (container) {
      const printWindow = window.open('', '', 'height=800,width=600');
      if (printWindow) {
        printWindow.document.write(`
          <html>
            <head>
              <title>Print QR Code - ${gateName}</title>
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
                <div class="gate-name-ar">${gate.name_ar}</div>
                <div class="gate-name-en">${gateName}</div>
                <div class="divider"></div>
                <div class="qr-container">
                  ${(container.querySelector('.qrcode-container canvas') as HTMLCanvasElement)?.outerHTML || ''}
                </div>
                <div class="instructions">
                  <p>Scan this QR code with your phone to access the gate</p>
                  <p>Have your PIN code ready</p>
                  <p style="font-size: 12px; margin-top: 20px; color: #9CA3AF;">ID: ${gateId}</p>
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
  }
}
