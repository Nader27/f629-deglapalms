import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { signal } from '@angular/core';
import * as qrcode from 'qrcode';

import { TranslationService } from '../../services/translation.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

interface Gate {
  id: string;
  name: string;
  qr_url: string;
  created_at: string;
}

@Component({
  selector: 'app-gate-qr-management',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  template: `
    <div class="min-h-screen bg-gray-50 p-6">
      <div class="max-w-6xl mx-auto">
        <!-- Header -->
        <div class="mb-8">
          <h1 class="text-3xl font-bold text-gray-900">QR Codes for Gates</h1>
          <p class="text-gray-600 mt-2">Display and print QR codes for residents to scan</p>
        </div>

        <!-- Loading State -->
        <div *ngIf="isLoading()" class="flex items-center justify-center py-12">
          <div class="text-center">
            <svg class="animate-spin h-12 w-12 mx-auto text-blue-600 mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
            <p class="text-gray-700 font-semibold">Loading gates...</p>
          </div>
        </div>

        <!-- Error State -->
        <div *ngIf="error() && !isLoading()" class="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
          <p class="text-red-700">{{ error() }}</p>
        </div>

        <!-- Gates Grid -->
        <div *ngIf="!isLoading() && gates().length > 0" class="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
          <div *ngFor="let gate of gates()" class="bg-white rounded-lg shadow-lg p-6">
            <!-- Gate Header -->
            <div class="mb-6">
              <h2 class="text-2xl font-bold text-gray-900">{{ gate.name }}</h2>
              <p class="text-sm text-gray-500 mt-1">{{ gate.id }}</p>
            </div>

            <!-- QR Code Container -->
            <div class="mb-6 flex justify-center bg-gray-50 p-4 rounded-lg" [attr.data-gate-id]="gate.id">
              <div #qrcodeContainer class="qrcode-container"></div>
            </div>

            <!-- QR URL Display -->
            <div class="mb-6 p-3 bg-blue-50 border border-blue-200 rounded-lg">
              <p class="text-xs text-gray-600 mb-1">QR URL:</p>
              <p class="text-sm font-mono text-blue-700 break-all">{{ qrCodeUrl(gate.id) }}</p>
            </div>

            <!-- Action Buttons -->
            <div class="flex gap-3">
              <button
                (click)="downloadQR(gate.id, gate.name)"
                class="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium flex items-center justify-center gap-2"
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-4 h-4">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 19.5l15-15m0 0H8.25m11.25 0v11.25" />
                </svg>
                Download
              </button>
              <button
                (click)="printQR(gate.id, gate.name)"
                class="flex-1 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition font-medium flex items-center justify-center gap-2"
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-4 h-4">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a60.773 60.773 0 012.25-.243m-2.25.243v2.445m18.902-6.084c.5-.324.999-.646 1.5-.96m-1.5.96a60.728 60.728 0 01-2.251.244m2.251-.244v2.445M18 8.5a6 6 0 00-12 0v2.064m12-2.064v2.064m0 3.728v2.447m0-2.447v-.052a6 6 0 00-12 0v.052m12 0v2.447m0-2.447v-.052a6 6 0 00-12 0v.052m12 0v2.447" />
                </svg>
                Print
              </button>
            </div>
          </div>
        </div>

        <!-- Batch Actions -->
        <div *ngIf="!isLoading() && gates().length > 0" class="bg-white rounded-lg shadow p-6 mb-8">
          <h3 class="text-lg font-bold text-gray-900 mb-4">Batch Actions</h3>
          <div class="flex flex-wrap gap-3">
            <button
              (click)="printAllQR()"
              class="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition font-medium flex items-center gap-2"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-5 h-5">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a60.773 60.773 0 012.25-.243m-2.25.243v2.445m18.902-6.084c.5-.324.999-.646 1.5-.96m-1.5.96a60.728 60.728 0 01-2.251.244m2.251-.244v2.445M18 8.5a6 6 0 00-12 0v2.064m12-2.064v2.064m0 3.728v2.447m0-2.447v-.052a6 6 0 00-12 0v.052m12 0v2.447m0-2.447v-.052a6 6 0 00-12 0v.052m12 0v2.447" />
              </svg>
              Print All QR Codes
            </button>
            <button
              (click)="downloadAllQR()"
              class="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium flex items-center gap-2"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-5 h-5">
                <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 19.5l15-15m0 0H8.25m11.25 0v11.25" />
              </svg>
              Download All as ZIP
            </button>
          </div>
        </div>

        <!-- Empty State -->
        <div *ngIf="!isLoading() && gates().length === 0" class="bg-white rounded-lg shadow p-12 text-center">
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-16 h-16 mx-auto text-gray-400 mb-4">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <h3 class="text-lg font-semibold text-gray-900 mb-2">No gates found</h3>
          <p class="text-gray-600">Configure gates in the database to display QR codes</p>
        </div>

        <!-- Instructions -->
        <div class="bg-blue-50 border border-blue-200 rounded-lg p-6 mt-8">
          <h3 class="text-lg font-bold text-gray-900 mb-4">How to Use</h3>
          <ol class="list-decimal list-inside space-y-2 text-gray-700">
            <li>Print the QR codes for each gate using the Print button</li>
            <li>Display the printed QR codes near each physical gate entrance</li>
            <li>Residents scan the QR code with their phone camera</li>
            <li>They are redirected to the gate access page where they can enter their PIN</li>
            <li>Optionally, download the QR codes to send to residents via email or WhatsApp</li>
          </ol>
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
      
      .print-only {
        display: block;
      }
      
      body {
        margin: 0;
        padding: 0;
      }
    }
  `]
})
export class GateQrManagementComponent implements OnInit {
  private translationService = inject(TranslationService);

  // State
  gates = signal<Gate[]>([]);
  isLoading = signal(true);
  error = signal<string | null>(null);

  ngOnInit() {
    this.loadGates();
  }

  private async loadGates() {
    try {
      this.isLoading.set(true);
      this.error.set(null);

      // In a real app, fetch from /api/gates
      // For now, use hardcoded gates
      const mockGates: Gate[] = [
        {
          id: '613bc93a-4c52-43fe-84d1-86f90bccf2a9',
          name: 'Front Gate',
          qr_url: `${this.getBaseUrl()}/gate/613bc93a-4c52-43fe-84d1-86f90bccf2a9`,
          created_at: new Date().toISOString()
        },
        {
          id: '018d7e29-4402-4ded-86f5-b5ca2a5052cf',
          name: 'Back Gate',
          qr_url: `${this.getBaseUrl()}/gate/018d7e29-4402-4ded-86f5-b5ca2a5052cf`,
          created_at: new Date().toISOString()
        }
      ];

      this.gates.set(mockGates);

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

  downloadQR(gateId: string, gateName: string) {
    const container = document.querySelector(`[data-gate-id="${gateId}"] .qrcode-container canvas`) as HTMLCanvasElement;
    if (container) {
      const link = document.createElement('a');
      link.href = container.toDataURL('image/png');
      link.download = `${gateName.replace(/\s+/g, '-')}-QR-Code.png`;
      link.click();
    }
  }

  downloadAllQR() {
    // Note: In a real app, use a library like jszip to create a zip file
    alert('Download all QR codes as ZIP - Feature coming soon! For now, download individually.');
  }

  printQR(gateId: string, gateName: string) {
    const container = document.querySelector(`[data-gate-id="${gateId}"]`) as HTMLElement;
    if (container) {
      const printWindow = window.open('', '', 'height=600,width=800');
      if (printWindow) {
        printWindow.document.write(`
          <html>
            <head>
              <title>Print QR Code - ${gateName}</title>
              <style>
                body { margin: 20px; font-family: Arial, sans-serif; }
                .gate-print { text-align: center; page-break-after: always; }
                .gate-name { font-size: 24px; font-weight: bold; margin-bottom: 20px; }
                .gate-id { font-size: 12px; color: #666; margin-bottom: 20px; }
                .qr-container { display: flex; justify-content: center; }
                .instructions { font-size: 12px; margin-top: 20px; color: #666; }
              </style>
            </head>
            <body>
              <div class="gate-print">
                <div class="gate-name">${gateName}</div>
                <div class="gate-id">ID: ${gateId}</div>
                <div class="qr-container">
                  ${(container.querySelector('.qrcode-container canvas') as HTMLCanvasElement)?.outerHTML || ''}
                </div>
                <div class="instructions">
                  <p>Scan this QR code with your phone to request gate access</p>
                  <p>Have your PIN code ready</p>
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

  printAllQR() {
    const printWindow = window.open('', '', 'height=600,width=800');
    if (printWindow) {
      let html = `
        <html>
          <head>
            <title>Print All QR Codes</title>
            <style>
              body { margin: 20px; font-family: Arial, sans-serif; }
              .gate-print { text-align: center; page-break-after: always; break-after: page; }
              .gate-name { font-size: 24px; font-weight: bold; margin-bottom: 20px; }
              .gate-id { font-size: 12px; color: #666; margin-bottom: 20px; }
              .qr-container { display: flex; justify-content: center; }
              .instructions { font-size: 12px; margin-top: 20px; color: #666; }
              @media print { body { margin: 0; padding: 10mm; } }
            </style>
          </head>
          <body>
      `;

      for (const gate of this.gates()) {
        const qrCanvas = document.querySelector(`[data-gate-id="${gate.id}"] .qrcode-container canvas`) as HTMLCanvasElement;
        if (qrCanvas) {
          html += `
            <div class="gate-print">
              <div class="gate-name">${gate.name}</div>
              <div class="gate-id">ID: ${gate.id}</div>
              <div class="qr-container">
                ${qrCanvas.outerHTML}
              </div>
              <div class="instructions">
                <p>Scan this QR code with your phone to request gate access</p>
                <p>Have your PIN code ready</p>
              </div>
            </div>
          `;
        }
      }

      html += '</body></html>';
      printWindow.document.write(html);
      printWindow.document.close();
      setTimeout(() => {
        printWindow.print();
      }, 250);
    }
  }
}
