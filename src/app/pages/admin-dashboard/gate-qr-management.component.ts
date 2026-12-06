import { Component, OnInit, OnDestroy, inject, computed, effect } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { signal } from '@angular/core';
import * as qrcode from 'qrcode';

import { TranslationService } from '../../services/translation.service';
import { SupabaseService } from '../../services/supabase.service';
import { RouterLink } from '@angular/router';
import { GateAccessLog, VisitorInvitation } from '../../models/visitor-access';

interface Gate {
  id: string;
  name: string;
  name_ar: string;
  qr_url: string;
  created_at: string;
}

@Component({
  selector: 'app-gate-qr-management',
  standalone: true,
  imports: [CommonModule, RouterLink, DatePipe],
  template: `
    <div class="min-h-screen bg-slate-100 p-6">
      <div class="max-w-6xl mx-auto">
        <!-- Header with Navigation -->
        <header class="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 class="text-2xl font-bold text-slate-800">Gate Control</h1>
            <p class="text-slate-500 text-sm">PIN Management, Audit Log, QR Codes for the Front and Back Gates</p>
          </div>
          <nav class="flex gap-2">
            <a routerLink="/" class="px-4 py-2 rounded-lg bg-white border border-slate-300 text-sm hover:bg-slate-50 flex items-center gap-2">
              🏠 View Public Page
            </a>
            <a routerLink="/admin/residents" class="px-4 py-2 rounded-lg bg-slate-800 text-white text-sm hover:bg-slate-700">← Residents</a>
          </nav>
        </header>

        <!-- Main Tabs: QR Code, PIN Management, Audit Log -->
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
          <!-- QR Code Tab with Gate Sub-Tabs -->
          <div *ngIf="activeTab() === 'qr'">
            <!-- Gate Sub-Tabs -->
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
          <div *ngIf="activeTab() === 'qr'">
            <div class="max-w-md mx-auto text-center">
              <!-- QR Code Container with clickable interaction -->
              <div class="mb-6 flex justify-center bg-slate-50 p-8 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-100 transition"
                (click)="downloadQR(selectedGateId(), selectedGate()?.name || '', selectedGate()?.name_ar || '')"
                [attr.data-gate-id]="selectedGateId()"
                title="Click to download">
                <div class="qrcode-container"></div>
              </div>

              <!-- Action Buttons -->
              <div class="flex flex-col gap-3 mb-6">
                <div class="grid grid-cols-2 md:grid-cols-2 gap-3">
                  <button
                    (click)="downloadQR(selectedGateId(), selectedGate()?.name || '', selectedGate()?.name_ar || '')"
                    class="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-500 font-medium text-sm"
                  >
                    ⬇️ Download
                  </button>
                  <button
                    (click)="printQR(selectedGateId(), selectedGate()?.name || '')"
                    class="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-500 font-medium text-sm"
                  >
                    🖨️ Print
                  </button>
                </div>
                <button
                  (click)="openGate(selectedGateId())"
                  [disabled]="cooldownActive()"
                  [class.opacity-50]="cooldownActive()"
                  class="w-full px-4 py-3 bg-orange-600 text-white rounded-lg hover:bg-orange-500 font-medium text-sm disabled:cursor-not-allowed transition relative overflow-hidden"
                >
                  <span *ngIf="!cooldownActive()">🔓 Open Gate</span>
                  <span *ngIf="cooldownActive()" class="flex items-center justify-center gap-2">
                    ⏱️ {{ cooldownSeconds() }}s
                  </span>
                </button>
              </div>

              <!-- Instructions -->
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
          </div>

          <!-- PIN Management Tab -->
          <div *ngIf="activeTab() === 'pins'" class="max-w-full">
            <div class="mb-4">
              <h3 class="text-lg font-semibold text-slate-800 mb-2">PIN Codes for All Gates</h3>
              <p class="text-sm text-slate-600">View and manage all visitor PIN codes that grant temporary access to any gate.</p>
            </div>

            <!-- PIN List - Mobile Card View, Desktop Table -->
            @if (visitorInvitations().length === 0) {
              <div class="px-4 py-8 text-center text-slate-500 text-sm bg-slate-50 rounded-lg border border-slate-200">
                No visitor invitations
              </div>
            } @else {
              <!-- Desktop: Table View -->
              <div class="hidden md:block border border-slate-200 rounded-lg overflow-auto max-h-96">
                <table class="w-full text-sm">
                  <thead class="bg-slate-50 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">PIN Code</th>
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Visitor Name</th>
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Apartment</th>
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Gate</th>
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Valid From</th>
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Valid Until</th>
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Uses</th>
                      <th class="text-right px-4 py-3 text-xs text-slate-600 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (invitation of visitorInvitations(); track invitation.id) {
                      <tr class="border-b border-slate-100 hover:bg-slate-50">
                        <td class="px-4 py-3 font-mono font-semibold text-slate-800">{{ invitation.pin_code }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ invitation.visitor_name }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ invitation.apartment_number }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ invitation.gate_id === '613bc93a-4c52-43fe-84d1-86f90bccf2a9' ? 'Front Gate' : 'Back Gate' }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ invitation.date_from | date: 'short' }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ invitation.date_to | date: 'short' }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ invitation.entries_used }} / {{ invitation.max_entries }}</td>
                        <td class="px-4 py-3 text-right">
                          <span *ngIf="invitation.status === 'approved'" class="px-2 py-1 rounded text-xs font-medium bg-emerald-100 text-emerald-700">Active</span>
                          <span *ngIf="invitation.status === 'pending'" class="px-2 py-1 rounded text-xs font-medium bg-yellow-100 text-yellow-700">Pending</span>
                          <span *ngIf="invitation.status === 'declined'" class="px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-700">Declined</span>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>

              <!-- Mobile: Card View -->
              <div class="md:hidden space-y-3">
                @for (invitation of visitorInvitations(); track invitation.id) {
                  <div class="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
                    <div class="flex justify-between items-start">
                      <div>
                        <p class="text-xs text-slate-500 uppercase font-semibold">PIN Code</p>
                        <p class="font-mono font-semibold text-slate-800">{{ invitation.pin_code }}</p>
                      </div>
                      <span *ngIf="invitation.status === 'approved'" class="px-2 py-1 rounded text-xs font-medium bg-emerald-100 text-emerald-700">Active</span>
                      <span *ngIf="invitation.status === 'pending'" class="px-2 py-1 rounded text-xs font-medium bg-yellow-100 text-yellow-700">Pending</span>
                      <span *ngIf="invitation.status === 'declined'" class="px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-700">Declined</span>
                    </div>
                    <div class="grid grid-cols-2 gap-2 text-sm">
                      <div>
                        <p class="text-xs text-slate-500">Visitor</p>
                        <p class="text-slate-700">{{ invitation.visitor_name }}</p>
                      </div>
                      <div>
                        <p class="text-xs text-slate-500">Apartment</p>
                        <p class="text-slate-700">{{ invitation.apartment_number }}</p>
                      </div>
                      <div>
                        <p class="text-xs text-slate-500">Gate</p>
                        <p class="text-slate-700">{{ invitation.gate_id === '613bc93a-4c52-43fe-84d1-86f90bccf2a9' ? 'Front Gate' : 'Back Gate' }}</p>
                      </div>
                      <div>
                        <p class="text-xs text-slate-500">Uses</p>
                        <p class="text-slate-700">{{ invitation.entries_used }} / {{ invitation.max_entries }}</p>
                      </div>
                      <div>
                        <p class="text-xs text-slate-500">Valid From</p>
                        <p class="text-slate-700">{{ invitation.date_from | date: 'short' }}</p>
                      </div>
                      <div>
                        <p class="text-xs text-slate-500">Valid Until</p>
                        <p class="text-slate-700">{{ invitation.date_to | date: 'short' }}</p>
                      </div>
                    </div>
                  </div>
                }
              </div>
            }

            <p class="mt-4 text-xs text-slate-500">PIN codes are managed through visitor invitations. Create new codes via the residents' visitor invitation requests.</p>
          </div>

          <!-- Audit Log Tab -->
          <div *ngIf="activeTab() === 'audit'">
            <div class="mb-4">
              <h3 class="text-lg font-semibold text-slate-800 mb-2">Access Log for All Gates</h3>
              <p class="text-sm text-slate-600">View all gate access attempts and manual opens from both gates.</p>
            </div>

            @if (auditLogs().length === 0) {
              <div class="px-4 py-8 text-center text-slate-500 text-sm bg-slate-50 rounded-lg border border-slate-200">
                No access logs yet
              </div>
            } @else {
              <!-- Desktop: Table View -->
              <div class="hidden md:block border border-slate-200 rounded-lg overflow-auto max-h-96">
                <table class="w-full text-sm">
                  <thead class="bg-slate-50 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Timestamp</th>
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Gate</th>
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Source</th>
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">PIN / Method</th>
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Visitor / Apartment</th>
                      <th class="text-right px-4 py-3 text-xs text-slate-600 font-semibold">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (log of auditLogs(); track log.id) {
                      <tr class="border-b border-slate-100 hover:bg-slate-50">
                        <td class="px-4 py-3 text-slate-700 whitespace-nowrap">{{ log.accessed_at | date: 'short' }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ log.gate_id === '613bc93a-4c52-43fe-84d1-86f90bccf2a9' ? 'Front Gate' : 'Back Gate' }}</td>
                        <td class="px-4 py-3">
                          <span *ngIf="log.pin_code" class="px-2 py-1 rounded text-xs font-medium bg-blue-100 text-blue-700">PIN Access</span>
                          <span *ngIf="!log.pin_code && log.success" class="px-2 py-1 rounded text-xs font-medium bg-purple-100 text-purple-700">Manual Open</span>
                          <span *ngIf="!log.success" class="px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-700">Denied</span>
                        </td>
                        <td class="px-4 py-3 font-mono text-slate-800">{{ log.pin_code || (log.success ? 'Admin' : log.error_code || '-') }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ log.visitor_name || log.apartment_number || 'Unknown' }}</td>
                        <td class="px-4 py-3 text-right">
                          <span *ngIf="log.success" class="px-2 py-1 rounded text-xs font-medium bg-emerald-100 text-emerald-700">✓ Granted</span>
                          <span *ngIf="!log.success" class="px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-700">✗ {{ log.error_message || 'Denied' }}</span>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>

              <!-- Mobile: Card View -->
              <div class="md:hidden space-y-3">
                @for (log of auditLogs(); track log.id) {
                  <div class="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
                    <div class="flex justify-between items-start">
                      <div>
                        <p class="text-xs text-slate-500 uppercase font-semibold">Timestamp</p>
                        <p class="text-slate-800">{{ log.accessed_at | date: 'short' }}</p>
                      </div>
                      <span *ngIf="log.success" class="px-2 py-1 rounded text-xs font-medium bg-emerald-100 text-emerald-700">✓ Granted</span>
                      <span *ngIf="!log.success" class="px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-700">✗ Denied</span>
                    </div>
                    <div class="grid grid-cols-2 gap-2 text-sm">
                      <div>
                        <p class="text-xs text-slate-500">Gate</p>
                        <p class="text-slate-700">{{ log.gate_id === '613bc93a-4c52-43fe-84d1-86f90bccf2a9' ? 'Front Gate' : 'Back Gate' }}</p>
                      </div>
                      <div>
                        <p class="text-xs text-slate-500">Source</p>
                        <div>
                          <span *ngIf="log.pin_code" class="px-2 py-1 rounded text-xs font-medium bg-blue-100 text-blue-700">PIN</span>
                          <span *ngIf="!log.pin_code && log.success" class="px-2 py-1 rounded text-xs font-medium bg-purple-100 text-purple-700">Manual</span>
                        </div>
                      </div>
                      <div>
                        <p class="text-xs text-slate-500">PIN / Method</p>
                        <p class="font-mono text-slate-800">{{ log.pin_code || (log.success ? 'Admin' : '-') }}</p>
                      </div>
                      <div>
                        <p class="text-xs text-slate-500">Visitor / Apt</p>
                        <p class="text-slate-700">{{ log.visitor_name || log.apartment_number || 'Unknown' }}</p>
                      </div>
                      @if (!log.success) {
                        <div class="col-span-2">
                          <p class="text-xs text-slate-500">Error</p>
                          <p class="text-red-700 text-sm">{{ log.error_message || log.error_code || 'Unknown' }}</p>
                        </div>
                      }
                    </div>
                  </div>
                }
              </div>
            }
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
export class GateQrManagementComponent implements OnInit, OnDestroy {
  private translationService = inject(TranslationService);
  private supabaseService = inject(SupabaseService);

  // State
  gates = signal<Gate[]>([]);
  selectedGateId = signal<string>('');
  activeTab = signal<'qr' | 'pins' | 'audit'>('qr');
  isLoading = signal(true);
  error = signal<string | null>(null);

  // Data signals
  visitorInvitations = signal<VisitorInvitation[]>([]);
  auditLogs = signal<GateAccessLog[]>([]);

  // Cooldown state
  cooldownActive = signal(false);
  cooldownSeconds = signal(0);
  private cooldownInterval: any = null;

  selectedGate = computed(() => {
    const gateId = this.selectedGateId();
    return this.gates().find(g => g.id === gateId) || this.gates()[0] || null;
  });

  constructor() {
    // Watch for tab changes to load appropriate data
    effect(() => {
      const tab = this.activeTab();
      const gateId = this.selectedGateId();
      
      if (tab === 'qr' && gateId) {
        // Generate QR code immediately after tab change/detection
        this.generateQRCodes();
      } else if (tab === 'pins') {
        // Load all visitor invitations for all gates
        this.loadVisitorInvitations();
      } else if (tab === 'audit') {
        // Load all audit logs for all gates
        this.loadAuditLogs();
      }
    });
  }

  ngOnInit() {
    this.loadGates();
  }

  ngOnDestroy() {
    if (this.cooldownInterval) {
      clearInterval(this.cooldownInterval);
    }
  }

  private async loadGates() {
    try {
      this.isLoading.set(true);
      this.error.set(null);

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
      
      if (mockGates.length > 0) {
        this.selectedGateId.set(mockGates[0].id);
      }

      // QR code will be generated by effect when tab is set to 'qr'
    } catch (err: any) {
      this.error.set(err.message || 'Failed to load gates');
    } finally {
      this.isLoading.set(false);
    }
  }

  private async loadVisitorInvitations() {
    try {
      const invitations = await this.supabaseService.getVisitorInvitations();
      // Show all invitations for all gates (not filtered)
      this.visitorInvitations.set(invitations);
    } catch (err: any) {
      console.error('Failed to load visitor invitations:', err);
      this.error.set('Failed to load visitor invitations');
    }
  }

  private async loadAuditLogs() {
    try {
      // Load logs from all gates
      const frontGateLogs = await this.supabaseService.getGateAccessLogs('613bc93a-4c52-43fe-84d1-86f90bccf2a9');
      const backGateLogs = await this.supabaseService.getGateAccessLogs('018d7e29-4402-4ded-86f5-b5ca2a5052cf');
      // Combine and sort by date descending
      const combinedLogs = [...frontGateLogs, ...backGateLogs].sort((a, b) => 
        new Date(b.accessed_at || '').getTime() - new Date(a.accessed_at || '').getTime()
      );
      this.auditLogs.set(combinedLogs);
    } catch (err: any) {
      console.error('Failed to load audit logs:', err);
      this.error.set('Failed to load audit logs');
    }
  }

  private generateQRCodes() {
    for (const gate of this.gates()) {
      const container = document.querySelector(`[data-gate-id="${gate.id}"] .qrcode-container`);
      if (container) {
        container.innerHTML = '';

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

  openGate(gateId: string) {
    if (this.cooldownActive()) return;
    
    this.cooldownActive.set(true);
    this.cooldownSeconds.set(10);

    this.cooldownInterval = setInterval(() => {
      const current = this.cooldownSeconds();
      if (current > 1) {
        this.cooldownSeconds.set(current - 1);
      } else {
        this.cooldownActive.set(false);
        this.cooldownSeconds.set(0);
        clearInterval(this.cooldownInterval);
      }
    }, 1000);
  }

  downloadQR(gateId: string, gateName: string, gateNameAr: string) {
    const container = document.querySelector(`[data-gate-id="${gateId}"] .qrcode-container canvas`) as HTMLCanvasElement;
    if (container) {
      const qrCanvas = container as HTMLCanvasElement;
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
      ctx.fillText(gateNameAr, finalCanvas.width / 2, 80);

      ctx.font = 'bold 16px Arial';
      ctx.fillText(gateName, finalCanvas.width / 2, 110);

      ctx.strokeStyle = '#D1D5DB';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(20, 130);
      ctx.lineTo(finalCanvas.width - 20, 130);
      ctx.stroke();

      const qrSize = 200;
      const qrX = (finalCanvas.width - qrSize) / 2;
      const qrY = 150;
      ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

      ctx.fillStyle = '#4B5563';
      ctx.font = '12px Arial';
      ctx.textAlign = 'center';
      ctx.fillText('Scan to access gate', finalCanvas.width / 2, 400);
      ctx.fillText(`ID: ${gateId.substring(0, 8)}...`, finalCanvas.width / 2, 420);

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
