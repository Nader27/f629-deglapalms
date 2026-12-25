import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, NgClass } from '@angular/common';
import { SupabaseService } from '../../../services/supabase.service';
import { GateAccessLog } from '../../../models/visitor-access';
import { gateName } from '../../../models/gates';

@Component({
  selector: 'app-gate-audit-tab',
  standalone: true,
  imports: [DatePipe, NgClass],
  template: `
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
              <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Approved by</th>
              <th class="text-right px-4 py-3 text-xs text-slate-600 font-semibold">Result</th>
            </tr>
          </thead>
          <tbody>
            @for (log of auditLogs(); track log.id) {
              <tr class="border-b border-slate-100 hover:bg-slate-50">
                <td class="px-4 py-3 text-slate-700 whitespace-nowrap">{{ log.accessed_at | date: 'short' }}</td>
                <td class="px-4 py-3 text-slate-700">{{ gateName(log.gate_id) }}</td>
                <td class="px-4 py-3">
                  <span class="px-2 py-1 rounded text-xs font-medium" [ngClass]="logSource(log).css">{{ logSource(log).label }}</span>
                </td>
                <td class="px-4 py-3 font-mono text-slate-800">{{ log.pin_code || (log.access_type === 'admin' ? 'Admin' : log.success ? '-' : log.error_code || '-') }}</td>
                <td class="px-4 py-3 text-slate-700">{{ log.visitor_name || log.apartment_number || 'Unknown' }}</td>
                <td class="px-4 py-3 text-slate-700">{{ log.granted_by || '-' }}</td>
                <td class="px-4 py-3 text-right">
                  @if (log.success) {
                    <span class="px-2 py-1 rounded text-xs font-medium bg-emerald-100 text-emerald-700">✓ Granted</span>
                  } @else {
                    <span class="px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-700">✗ {{ log.error_message || 'Denied' }}</span>
                  }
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
              @if (log.success) {
                <span class="px-2 py-1 rounded text-xs font-medium bg-emerald-100 text-emerald-700">✓ Granted</span>
              } @else {
                <span class="px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-700">✗ Denied</span>
              }
            </div>
            <div class="grid grid-cols-2 gap-2 text-sm">
              <div>
                <p class="text-xs text-slate-500">Gate</p>
                <p class="text-slate-700">{{ gateName(log.gate_id) }}</p>
              </div>
              <div>
                <p class="text-xs text-slate-500">Source</p>
                <div>
                  <span class="px-2 py-1 rounded text-xs font-medium" [ngClass]="logSource(log).css">{{ logSource(log).label }}</span>
                </div>
              </div>
              <div>
                <p class="text-xs text-slate-500">PIN / Method</p>
                <p class="font-mono text-slate-800">{{ log.pin_code || (log.access_type === 'admin' ? 'Admin' : '-') }}</p>
              </div>
              <div>
                <p class="text-xs text-slate-500">Visitor / Apt</p>
                <p class="text-slate-700">{{ log.visitor_name || log.apartment_number || 'Unknown' }}</p>
              </div>
              <div>
                <p class="text-xs text-slate-500">Approved by</p>
                <p class="text-slate-700 break-all">{{ log.granted_by || '-' }}</p>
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
  `,
})
export class GateAuditTabComponent implements OnInit {
  private supabaseService = inject(SupabaseService);

  readonly gateName = gateName;
  auditLogs = signal<GateAccessLog[]>([]);

  ngOnInit() {
    this.loadAuditLogs();
  }

  private async loadAuditLogs() {
    try {
      this.auditLogs.set(await this.supabaseService.getAllGateAccessLogs());
    } catch (err: unknown) {
      console.error('Failed to load audit logs:', err);
    }
  }

  logSource(log: GateAccessLog): { label: string; css: string } {
    if (!log.success) return { label: 'Denied', css: 'bg-red-100 text-red-700' };
    if (log.access_type === 'request') return { label: 'Request', css: 'bg-amber-100 text-amber-700' };
    if (log.access_type === 'admin') return { label: 'Admin Open', css: 'bg-purple-100 text-purple-700' };
    return { label: 'PIN Access', css: 'bg-blue-100 text-blue-700' };
  }
}
