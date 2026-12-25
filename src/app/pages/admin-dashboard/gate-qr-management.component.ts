import { Component, OnInit, OnDestroy, inject, computed, effect } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { signal } from '@angular/core';
import * as qrcode from 'qrcode';

import { TranslationService } from '../../services/translation.service';
import { SupabaseService, GateWebhookStatus } from '../../services/supabase.service';
import { GateAccessLog, VisitorInvitation } from '../../models/visitor-access';
import { generateBuildingLayout } from '../../models/building';
import { ManageGateCardsComponent } from './manage-gate-cards.component';

type DurationUnit = 'minutes' | 'hours' | 'days';
const DURATION_MS: Record<DurationUnit, number> = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };

type PinFilter = 'all' | 'active' | 'pending' | 'inactive';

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
  imports: [CommonModule, DatePipe, ManageGateCardsComponent],
  template: `
    <div class="bg-slate-100 p-6">
      <div class="max-w-6xl mx-auto">
        <!-- Header with Navigation -->
        <header class="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 class="text-2xl font-bold text-slate-800">Gate Control</h1>
            <p class="text-slate-500 text-sm">PIN Management, Audit Log, QR Codes for the Front and Back Gates</p>
          </div>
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
            <button 
              (click)="activeTab.set('cards')"
              [class.border-b-2]="activeTab() === 'cards'"
              [class.border-indigo-600]="activeTab() === 'cards'"
              [class.text-indigo-600]="activeTab() === 'cards'"
              [class.text-slate-600]="activeTab() !== 'cards'"
              class="px-4 py-3 font-semibold text-sm hover:text-indigo-600 transition"
            >
              Gate Cards
            </button>
            <button 
              (click)="activeTab.set('settings')"
              [class.border-b-2]="activeTab() === 'settings'"
              [class.border-indigo-600]="activeTab() === 'settings'"
              [class.text-indigo-600]="activeTab() === 'settings'"
              [class.text-slate-600]="activeTab() !== 'settings'"
              class="px-4 py-3 font-semibold text-sm hover:text-indigo-600 transition"
            >
              Gate Settings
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
          </div>
          <div *ngIf="activeTab() === 'qr'">
            <div class="max-w-md mx-auto text-center">
              <!-- QR Code Container with clickable interaction -->
              <a class="mb-6 flex justify-center bg-slate-50 p-8 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-100 transition"
                [href]="qrCodeUrl(selectedGateId())" target="_blank" rel="noopener"
                [attr.data-gate-id]="selectedGateId()"
                title="Open gate page">
                <div class="qrcode-container"></div>
              </a>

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
                <p *ngIf="openGateMessage() as m" class="text-sm text-center" [class.text-emerald-700]="m.ok" [class.text-red-600]="!m.ok">{{ m.text }}</p>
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
          </div>

          <!-- PIN Management Tab -->
          <div *ngIf="activeTab() === 'pins'" class="max-w-full">
            <div class="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 class="text-lg font-semibold text-slate-800 mb-2">PIN Codes for All Gates</h3>
                <p class="text-sm text-slate-600">View and manage all visitor PIN codes that grant temporary access to any gate.</p>
              </div>
            </div>

            @if (pinNotice()) {
              <p class="mb-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-3 py-2">{{ pinNotice() }}</p>
            }

            @if (shareInvitation(); as inv) {
              <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" (click)="shareInvitation.set(null)">
                <div class="bg-white rounded-xl shadow-xl w-full max-w-md p-5" (click)="$event.stopPropagation()">
                  <h3 class="text-lg font-semibold text-slate-800">Share invitation</h3>
                  <p class="text-sm text-slate-600 mt-1">{{ inv.visitor_name }} · Apt {{ inv.apartment_number }}</p>
                  <p class="my-4 text-center font-mono text-3xl font-bold tracking-widest text-slate-800">{{ inv.pin_code }}</p>
                  <pre class="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 max-h-48 overflow-auto whitespace-pre-wrap">{{ invitationMessage(inv) }}</pre>
                  <div class="flex flex-wrap justify-end gap-2 mt-4">
                    <button type="button" (click)="copyInvitation(inv)" class="px-3 py-2 text-sm rounded-lg bg-slate-100 hover:bg-slate-200">{{ copied() ? 'Copied ✓' : 'Copy invitation' }}</button>
                    <a [href]="whatsappShareUrl(inv)" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg bg-green-600 text-white hover:bg-green-500">
                      <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path [attr.d]="whatsappIcon"/></svg>
                      Share on WhatsApp
                    </a>
                    <button type="button" (click)="shareInvitation.set(null)" class="px-3 py-2 text-sm rounded-lg border border-slate-300 hover:bg-slate-50">Close</button>
                  </div>
                </div>
              </div>
            }

            @if (showPinForm()) {
              <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" (click)="closePinForm()">
              <div class="bg-white rounded-xl shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-5" (click)="$event.stopPropagation()">
              <h3 class="text-lg font-semibold text-slate-800 mb-4">{{ editingPinId() ? 'Edit PIN' : 'Create PIN' }}</h3>
              <form (submit)="$event.preventDefault(); savePin()" class="grid gap-4 sm:grid-cols-2">
                <label class="block">
                  <span class="text-xs font-semibold text-slate-700">Apartment *</span>
                  <select [value]="pinForm().apartment" (change)="patchPinForm({ apartment: $any($event.target).value })" class="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2">
                    <option value="">-- Select --</option>
                    @for (a of apartmentNumbers; track a) { <option [value]="a">{{ a }}</option> }
                  </select>
                </label>
                <label class="block">
                  <span class="text-xs font-semibold text-slate-700">Gate *</span>
                  <select [value]="pinForm().gateId" (change)="patchPinForm({ gateId: $any($event.target).value })" class="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2">
                    @for (g of gates(); track g.id) { <option [value]="g.id" [selected]="g.id === pinForm().gateId">{{ g.name }}</option> }
                  </select>
                </label>
                <label class="block sm:col-span-2">
                  <span class="text-xs font-semibold text-slate-700">Visitor name *</span>
                  <input [value]="pinForm().visitor" (input)="patchPinForm({ visitor: $any($event.target).value })" class="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2" />
                </label>
                <div>
                  <span class="text-xs font-semibold text-slate-700">Valid from *</span>
                  <div class="mt-1 flex gap-2">
                    <input type="datetime-local" [value]="pinForm().from" [attr.min]="editingPinId() ? null : nowLocal()" (change)="setPinFrom($any($event.target).value)" class="flex-1 min-w-0 border border-slate-300 rounded-lg px-3 py-2" />
                    <button type="button" (click)="setPinFrom('')" class="shrink-0 rounded-lg border border-indigo-300 text-indigo-600 text-xs px-3 hover:bg-indigo-50">Use current time</button>
                  </div>
                </div>
                <div>
                  <span class="text-xs font-semibold text-slate-700">Valid for *</span>
                  <div class="mt-1 flex gap-2">
                    <input type="number" min="1" [value]="pinForm().duration" (input)="patchPinForm({ duration: +$any($event.target).value })" class="w-1/2 border border-slate-300 rounded-lg px-3 py-2" />
                    <select [value]="pinForm().unit" (change)="patchPinForm({ unit: $any($event.target).value })" class="w-1/2 border border-slate-300 rounded-lg px-3 py-2">
                      <option value="minutes">Minutes</option>
                      <option value="hours">Hours</option>
                      <option value="days" [selected]="pinForm().unit === 'days'">Days</option>
                    </select>
                  </div>
                </div>
                <div>
                  <span class="text-xs font-semibold text-slate-700">Valid until</span>
                  <div class="mt-1 border border-slate-200 bg-slate-50 rounded-lg px-3 py-2 text-sm text-slate-700 min-h-[2.5rem]">{{ pinValidUntil() ? (pinValidUntil() | date: 'medium') : '—' }}</div>
                </div>
                <label class="block">
                  <span class="text-xs font-semibold text-slate-700">Maximum entries</span>
                  <input type="number" min="1" [value]="pinForm().maxEntries" (input)="patchPinForm({ maxEntries: +$any($event.target).value })" class="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2" />
                </label>
                <div class="sm:col-span-2 flex items-center justify-end gap-3">
                  @if (pinFormMessage()) { <span class="mr-auto text-sm text-red-600">{{ pinFormMessage() }}</span> }
                  <button type="button" (click)="closePinForm()" class="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50">Cancel</button>
                  <button type="submit" [disabled]="!pinFormValid() || pinSaving()" class="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50">
                    {{ pinSaving() ? 'Saving…' : (editingPinId() ? 'Save changes' : 'Create PIN') }}
                  </button>
                </div>
              </form>
              </div>
              </div>
            }

            <div class="mb-4 flex flex-wrap items-center gap-2">
              @for (f of pinFilters; track f.id) {
                <button type="button" (click)="pinFilter.set(f.id)"
                  [class]="pinFilter() === f.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'"
                  class="px-3 py-1.5 rounded-full text-xs font-semibold transition">
                  {{ f.label }} ({{ pinCount(f.id) }})
                </button>
              }
              <button type="button" (click)="openPinForm()"
                class="px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition">
                + Create PIN
              </button>
              <input type="search" [value]="pinSearch()" (input)="pinSearch.set($any($event.target).value)"
                placeholder="Search PIN, visitor or apartment"
                class="ml-auto w-full sm:w-64 border border-slate-300 rounded-lg px-3 py-1.5 text-sm" />
            </div>

            <!-- PIN List - Mobile Card View, Desktop Table -->
            @if (filteredPins().length === 0) {
              <div class="px-4 py-8 text-center text-slate-500 text-sm bg-slate-50 rounded-lg border border-slate-200">
                No PIN codes match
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
                      <th class="text-right px-4 py-3 text-xs text-slate-600 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (invitation of filteredPins(); track invitation.id) {
                      <tr class="border-b border-slate-100 hover:bg-slate-50">
                        <td class="px-4 py-3 font-mono font-semibold text-slate-800">{{ invitation.pin_code || '—' }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ invitation.visitor_name }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ invitation.apartment_number }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ invitation.gate_id === '613bc93a-4c52-43fe-84d1-86f90bccf2a9' ? 'Front Gate' : 'Back Gate' }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ invitation.date_from | date: 'short' }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ invitation.date_to | date: 'short' }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ invitation.entries_used }} / {{ invitation.max_entries }}</td>
                        <td class="px-4 py-3 text-right">
                          <span [class]="pinState(invitation).css" class="px-2 py-1 rounded text-xs font-medium">{{ pinState(invitation).label }}</span>
                        </td>
                        <td class="px-4 py-3 text-right whitespace-nowrap">
                          @if (invitation.status === 'pending') {
                            <button type="button" (click)="approvePin(invitation)" class="px-2 py-1 text-xs rounded bg-emerald-100 text-emerald-700 hover:bg-emerald-200">Approve</button>
                            <button type="button" (click)="declinePin(invitation)" class="ml-1 px-2 py-1 text-xs rounded bg-red-100 text-red-700 hover:bg-red-200">Decline</button>
                          }
                          @if (invitation.status === 'approved') {
                            <button type="button" (click)="openPinForm(invitation)" class="ml-1 px-2 py-1 text-xs rounded bg-indigo-100 text-indigo-700 hover:bg-indigo-200">Edit</button>
                            @if (pinState(invitation).key === 'active') {
                              <button type="button" (click)="revokePin(invitation)" class="ml-1 px-2 py-1 text-xs rounded bg-red-100 text-red-700 hover:bg-red-200">Revoke</button>
                              <button type="button" (click)="shareInvitation.set(invitation)" class="ml-1 inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-green-600 text-white hover:bg-green-500">
                                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path [attr.d]="whatsappIcon"/></svg>
                                Share invitation
                              </button>
                            }
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>

              <!-- Mobile: Card View -->
              <div class="md:hidden space-y-3">
                @for (invitation of filteredPins(); track invitation.id) {
                  <div class="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
                    <div class="flex justify-between items-start">
                      <div>
                        <p class="text-xs text-slate-500 uppercase font-semibold">PIN Code</p>
                        <p class="font-mono font-semibold text-slate-800">{{ invitation.pin_code || '—' }}</p>
                      </div>
                      <span [class]="pinState(invitation).css" class="px-2 py-1 rounded text-xs font-medium">{{ pinState(invitation).label }}</span>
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
                    @if (invitation.status === 'approved' || invitation.status === 'pending') {
                      <div class="flex flex-wrap gap-2 pt-1">
                        @if (invitation.status === 'pending') {
                          <button type="button" (click)="approvePin(invitation)" class="px-3 py-1.5 text-xs rounded bg-emerald-100 text-emerald-700 hover:bg-emerald-200">Approve</button>
                          <button type="button" (click)="declinePin(invitation)" class="px-3 py-1.5 text-xs rounded bg-red-100 text-red-700 hover:bg-red-200">Decline</button>
                        }
                        @if (invitation.status === 'approved') {
                          <button type="button" (click)="openPinForm(invitation)" class="px-3 py-1.5 text-xs rounded bg-indigo-100 text-indigo-700 hover:bg-indigo-200">Edit</button>
                          @if (pinState(invitation).key === 'active') {
                            <button type="button" (click)="revokePin(invitation)" class="px-3 py-1.5 text-xs rounded bg-red-100 text-red-700 hover:bg-red-200">Revoke</button>
                            <button type="button" (click)="shareInvitation.set(invitation)" class="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded bg-green-600 text-white hover:bg-green-500">
                              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path [attr.d]="whatsappIcon"/></svg>
                              Share invitation
                            </button>
                          }
                        }
                      </div>
                    }
                  </div>
                }
              </div>
            }
          </div>

          <div *ngIf="activeTab() === 'settings'" class="max-w-3xl space-y-6">
            <div>
              <h3 class="text-lg font-semibold text-slate-800">Gate Settings</h3>
              <p class="text-sm text-slate-600">Overview of gate configuration stored in the database.</p>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
              @for (s of settingsStats(); track s.label) {
                <div class="rounded-lg border border-slate-200 bg-white p-3">
                  <div class="text-2xl font-bold text-slate-800">{{ s.value }}</div>
                  <div class="text-xs text-slate-500">{{ s.label }}</div>
                </div>
              }
            </div>

            <div class="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <h4 class="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-50">Gates</h4>
              <ul class="divide-y divide-slate-100">
                @for (g of gates(); track g.id) {
                  <li class="px-4 py-3 text-sm">
                    <div class="font-semibold text-slate-800">{{ g.name }} <span class="text-slate-500 font-normal" dir="rtl">{{ g.name_ar }}</span></div>
                    <div class="text-xs text-slate-500 break-all">{{ qrCodeUrl(g.id) }}</div>
                    <div class="text-xs mt-1 break-all">
                      <span class="font-semibold text-slate-600">Webhook:</span>
                      @if (webhookFor(g.id); as w) {
                        @if (w.configured) {
                          <span class="text-emerald-700">Configured</span>
                          <span class="text-slate-500 font-mono">{{ w.url }}</span>
                          <span class="text-slate-400">· secret {{ w.secret_configured ? 'set' : 'not set' }}</span>
                        } @else {
                          <span class="text-red-600">Not configured</span>
                          <span class="text-slate-400">(add "{{ w.name.toLowerCase() }}" to GATE_DEVICE_CONFIG)</span>
                        }
                      } @else {
                        <span class="text-slate-400">{{ webhookError() ? 'Unavailable' : 'Loading…' }}</span>
                      }
                    </div>
                    <div class="text-xs text-slate-400">Created {{ g.created_at | date:'mediumDate' }}</div>
                  </li>
                }
              </ul>
            </div>

            <label class="block max-w-md">
              <span class="text-sm font-semibold text-slate-700">Access request timeout (minutes)</span>
              <input type="number" min="1" max="1440" step="1" [value]="timeoutMinutes()" (input)="timeoutMinutes.set(+$any($event.target).value)"
                class="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2" />
              <span class="text-xs text-slate-500">How long a visitor's request stays open for approval (1–1440).</span>
            </label>
            <label class="block max-w-md">
              <span class="text-sm font-semibold text-slate-700">WhatsApp support number or link</span>
              <input type="text" [value]="supportWhatsapp()" (input)="supportWhatsapp.set($any($event.target).value)" placeholder="201001234567 or https://wa.me/..."
                class="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2" />
              <span class="text-xs text-slate-500">Used by the "WhatsApp Support" button on the gate page. Use the international number without + or spaces, or a full link.</span>
            </label>
            <button type="button" (click)="saveTimeout()" [disabled]="!timeoutValid() || savingSettings()"
              class="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50">
              {{ savingSettings() ? 'Saving…' : 'Save' }}
            </button>
            <p *ngIf="settingsMessage()" class="text-sm text-slate-600">{{ settingsMessage() }}</p>
          </div>

          <div *ngIf="activeTab() === 'cards'">
            <app-manage-gate-cards />
          </div>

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
                      <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Approved by</th>
                      <th class="text-right px-4 py-3 text-xs text-slate-600 font-semibold">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (log of auditLogs(); track log.id) {
                      <tr class="border-b border-slate-100 hover:bg-slate-50">
                        <td class="px-4 py-3 text-slate-700 whitespace-nowrap">{{ log.accessed_at | date: 'short' }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ log.gate_id === '613bc93a-4c52-43fe-84d1-86f90bccf2a9' ? 'Front Gate' : 'Back Gate' }}</td>
                        <td class="px-4 py-3">
                          <span class="px-2 py-1 rounded text-xs font-medium" [ngClass]="logSource(log).css">{{ logSource(log).label }}</span>
                        </td>
                        <td class="px-4 py-3 font-mono text-slate-800">{{ log.pin_code || (log.access_type === 'admin' ? 'Admin' : log.success ? '-' : log.error_code || '-') }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ log.visitor_name || log.apartment_number || 'Unknown' }}</td>
                        <td class="px-4 py-3 text-slate-700">{{ log.granted_by || '-' }}</td>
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
export class GateQrManagementComponent implements OnInit, OnDestroy {
  private translationService = inject(TranslationService);
  private supabaseService = inject(SupabaseService);

  // State
  gates = signal<Gate[]>([]);
  selectedGateId = signal<string>('');
  activeTab = signal<'qr' | 'pins' | 'audit' | 'cards' | 'settings'>('qr');
  timeoutMinutes = signal(30);
  supportWhatsapp = signal('');
  webhooks = signal<GateWebhookStatus[]>([]);
  webhookError = signal(false);
  webhookFor(gateId: string) {
    return this.webhooks().find(w => w.gate_id === gateId) ?? null;
  }
  savingSettings = signal(false);
  settingsMessage = signal('');
  timeoutValid = computed(() => Number.isInteger(this.timeoutMinutes()) && this.timeoutMinutes() >= 1 && this.timeoutMinutes() <= 1440);

  cardCounts = signal({ total: 0, blocked: 0, staff: 0 });
  settingsStats = computed(() => [
    { label: 'Gates', value: this.gates().length },
    { label: 'Gate cards', value: this.cardCounts().total },
    { label: 'Blocked / staff cards', value: `${this.cardCounts().blocked} / ${this.cardCounts().staff}` },
    { label: 'Active PINs', value: this.pinCount('active') },
  ]);

  showPinForm = signal(false);
  editingPin = signal<VisitorInvitation | null>(null);
  editingPinId = computed(() => this.editingPin()?.id ?? null);
  pinNotice = signal('');
  pinSaving = signal(false);
  pinFormMessage = signal('');
  apartmentNumbers = generateBuildingLayout().map(a => a.apt_number).sort();
  pinForm = signal(this.emptyPinForm());
  pinValidFrom = computed(() => {
    const d = new Date(this.pinForm().from);
    return isNaN(d.getTime()) ? null : d;
  });
  pinValidUntil = computed(() => {
    const from = this.pinValidFrom();
    const n = this.pinForm().duration;
    return from && n > 0 ? new Date(from.getTime() + n * DURATION_MS[this.pinForm().unit]) : null;
  });
  pinFormValid = computed(() => {
    const f = this.pinForm();
    return !!f.apartment && !!f.gateId && !!f.visitor.trim() && !!this.pinValidUntil() && Number.isInteger(f.maxEntries)
      && f.maxEntries >= Math.max(1, this.editingPin()?.entries_used ?? 0);
  });

  private emptyPinForm() {
    return {
      apartment: '',
      gateId: this.gates()?.[0]?.id ?? '',
      visitor: '',
      from: this.nowLocal(),
      duration: 1,
      unit: 'days' as DurationUnit,
      maxEntries: 1,
    };
  }

  nowLocal(): string {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  patchPinForm(patch: Partial<ReturnType<GateQrManagementComponent['emptyPinForm']>>) {
    this.pinForm.update(f => ({ ...f, ...patch }));
  }

  /** Past or empty values snap back to the current time (new PINs only). */
  setPinFrom(value: string) {
    const now = this.nowLocal();
    const keep = !!value && (this.editingPin() !== null || value >= now);
    this.patchPinForm({ from: keep ? value : now });
  }

  openPinForm(inv?: VisitorInvitation) {
    this.pinFormMessage.set('');
    this.pinNotice.set('');
    this.editingPin.set(inv ?? null);
    if (inv) {
      const from = new Date(inv.date_from);
      const ms = Math.max(60_000, new Date(inv.date_to).getTime() - from.getTime());
      const unit: DurationUnit = ms % DURATION_MS.days === 0 ? 'days' : ms % DURATION_MS.hours === 0 ? 'hours' : 'minutes';
      const pad = (n: number) => String(n).padStart(2, '0');
      this.pinForm.set({
        apartment: String(inv.apartment_number).padStart(3, '0'),
        gateId: inv.gate_id,
        visitor: inv.visitor_name,
        from: `${from.getFullYear()}-${pad(from.getMonth() + 1)}-${pad(from.getDate())}T${pad(from.getHours())}:${pad(from.getMinutes())}`,
        duration: Math.round(ms / DURATION_MS[unit]),
        unit,
        maxEntries: inv.max_entries,
      });
    } else {
      this.pinForm.set(this.emptyPinForm());
    }
    this.showPinForm.set(true);
  }

  closePinForm() {
    this.showPinForm.set(false);
  }

  async savePin() {
    if (!this.pinFormValid()) return;
    const editing = this.editingPin();
    // A form left open may now hold a start time in the past
    if (!editing) this.setPinFrom(this.pinForm().from);
    const f = this.pinForm();
    const payload = {
      apartment_number: parseInt(f.apartment, 10),
      visitor_name: f.visitor.trim(),
      gate_id: f.gateId,
      date_from: this.pinValidFrom()!.toISOString(),
      date_to: this.pinValidUntil()!.toISOString(),
      max_entries: f.maxEntries,
    };
    this.pinSaving.set(true);
    this.pinFormMessage.set('');
    try {
      if (editing) {
        await this.supabaseService.updateVisitorInvitation(editing.id, payload);
        this.pinNotice.set(`PIN ${editing.pin_code} updated.`);
      } else {
        const inv = await this.supabaseService.createApprovedVisitorPin(payload);
        this.pinFilter.set('active');
        this.pinNotice.set(`PIN created: ${inv.pin_code}`);
      }
      this.showPinForm.set(false);
      await this.loadVisitorInvitations();
    } catch (err) {
      console.error('Failed to save PIN:', err);
      this.pinFormMessage.set('Failed to save PIN.');
    } finally {
      this.pinSaving.set(false);
    }
  }

  pinFilters: { id: PinFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'active', label: 'Active' },
    { id: 'pending', label: 'Pending' },
    { id: 'inactive', label: 'Expired / Revoked' },
  ];
  pinFilter = signal<PinFilter>('active');
  pinSearch = signal('');
  filteredPins = computed(() => {
    const filter = this.pinFilter();
    const q = this.pinSearch().trim().toLowerCase();
    return this.visitorInvitations().filter(inv =>
      this.matchesPinFilter(inv, filter) &&
      (!q || `${inv.pin_code ?? ''} ${inv.visitor_name} ${inv.apartment_number}`.toLowerCase().includes(q)));
  });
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
      const gates = this.gates();
      
      if (tab === 'qr' && gateId && gates.length) {
        // Wait for the container to be rendered before drawing
        setTimeout(() => this.generateQRCodes());
      } else if (tab === 'pins') {
        // Load all visitor invitations for all gates
        this.loadVisitorInvitations();
      } else if (tab === 'audit') {
        // Load all audit logs for all gates
        this.loadAuditLogs();
      } else if (tab === 'settings') {
        this.supabaseService.getGateAccessTimeout().then(m => this.timeoutMinutes.set(m));
        this.supabaseService.getGateSupportWhatsapp().then(v => this.supportWhatsapp.set(v));
        this.webhookError.set(false);
        this.supabaseService.getGateWebhookStatus().then(s => this.webhooks.set(s)).catch(() => this.webhookError.set(true));
        this.supabaseService.getGateCards().then(c => this.cardCounts.set({
          total: c.length,
          blocked: c.filter(x => x.is_blocked).length,
          staff: c.filter(x => !!x.staff_role).length,
        })).catch(err => console.error('Failed to load gate card stats:', err));
        this.loadVisitorInvitations();
      }
    });
  }

  async saveTimeout() {
    this.savingSettings.set(true);
    this.settingsMessage.set('');
    try {
      this.timeoutMinutes.set(await this.supabaseService.setGateAccessTimeout(this.timeoutMinutes()));
      this.supportWhatsapp.set(await this.supabaseService.setGateSupportWhatsapp(this.supportWhatsapp()));
      this.settingsMessage.set('Saved.');
    } catch (err) {
      console.error('Failed to save gate settings:', err);
      this.settingsMessage.set('Save failed. Has migration 002 been run?');
    } finally {
      this.savingSettings.set(false);
    }
  }

  ngOnInit() {
    this.loadGates();
    this.supabaseService.getApartmentPhones()
      .then(rows => this.apartmentPhones.set(new Map(rows.map(r => [Number(r.apt_number), r.resident_phone || r.owner_phone || '']))))
      .catch(() => {});
  }

  private apartmentPhones = signal<Map<number, string>>(new Map());
  shareInvitation = signal<VisitorInvitation | null>(null);
  copied = signal(false);
  readonly whatsappIcon = 'M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.69.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35M12.05 21.8h-.01a9.9 9.9 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.9 9.9 0 0 1-1.51-5.26c0-5.45 4.44-9.89 9.9-9.89 2.64 0 5.12 1.03 6.99 2.9a9.8 9.8 0 0 1 2.89 7c0 5.45-4.44 9.89-9.89 9.89M20.52 3.45A11.8 11.8 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.9c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.9 11.9 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.9 0-3.18-1.24-6.17-3.42-8.45';

  copyInvitation(inv: VisitorInvitation) {
    navigator.clipboard.writeText(this.invitationMessage(inv));
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
  }

  /** WhatsApp link with the invitation message, addressed to the apartment's phone when known. */
  whatsappShareUrl(inv: VisitorInvitation): string {
    const phone = this.normalizePhone(this.apartmentPhones().get(inv.apartment_number) ?? '');
    return `https://wa.me/${phone}?text=${encodeURIComponent(this.invitationMessage(inv))}`;
  }

  invitationMessage(inv: VisitorInvitation): string {
    const gate = inv.gate_id === '613bc93a-4c52-43fe-84d1-86f90bccf2a9' ? 'Front Gate' : 'Back Gate';
    const gateAr = inv.gate_id === '613bc93a-4c52-43fe-84d1-86f90bccf2a9' ? 'البوابة الأمامية' : 'البوابة الخلفية';
    const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
    const link = `${this.getBaseUrl()}/scan?pin=${encodeURIComponent(inv.pin_code ?? '')}`;
    return [
      `🏢 *Deglapalms F629*`,
      `🔑 *Gate Invitation*`,
      ``,
      `Hello ${inv.visitor_name} 👋`,
      `You're invited. Use the PIN below at the gate:`,
      ``,
      `🔢 PIN: *${inv.pin_code}*`,
      `🚪 Gate: ${gate}`,
      `🕒 From: ${fmt(inv.date_from)}`,
      `🕓 Until: ${fmt(inv.date_to)}`,
      `🔁 Entries: ${inv.max_entries}`,
      ``,
      `📲 Tap to scan the gate QR code and open the gate:`,
      link,
      ``,
      `━━━━━━━━━━━━`,
      ``,
      `🏢 *ديجلا بالمز F629*`,
      `🔑 *دعوة دخول*`,
      ``,
      `أهلاً ${inv.visitor_name} 👋`,
      `استخدم الرقم السري التالي عند البوابة:`,
      ``,
      `🔢 الرقم السري: *${inv.pin_code}*`,
      `🚪 البوابة: ${gateAr}`,
      `🕒 من: ${fmt(inv.date_from)}`,
      `🕓 حتى: ${fmt(inv.date_to)}`,
      `🔁 عدد مرات الدخول: ${inv.max_entries}`,
      ``,
      `📲 اضغط لمسح كود البوابة وفتحها:`,
      link,
    ].join('\n');
  }

  /** Local numbers starting with 0 are treated as Egyptian (+20). */
  private normalizePhone(raw: string): string {
    const digits = raw.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('00')) return digits.slice(2);
    if (digits.startsWith('0')) return `20${digits.slice(1)}`;
    return digits;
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

  pinState(inv: VisitorInvitation): { key: 'active' | 'pending' | 'inactive'; label: string; css: string } {
    if (inv.status === 'pending') return { key: 'pending', label: 'Pending', css: 'bg-yellow-100 text-yellow-700' };
    if (inv.status === 'declined') {
      const revoked = !!inv.pin_code;
      return { key: 'inactive', label: revoked ? 'Revoked' : 'Declined', css: 'bg-red-100 text-red-700' };
    }
    if (new Date(inv.date_to).getTime() < Date.now()) return { key: 'inactive', label: 'Expired', css: 'bg-slate-200 text-slate-700' };
    if (inv.entries_used >= inv.max_entries) return { key: 'inactive', label: 'Used up', css: 'bg-slate-200 text-slate-700' };
    return { key: 'active', label: 'Active', css: 'bg-emerald-100 text-emerald-700' };
  }

  private matchesPinFilter(inv: VisitorInvitation, filter: PinFilter): boolean {
    return filter === 'all' || this.pinState(inv).key === filter;
  }

  pinCount(filter: PinFilter): number {
    return this.visitorInvitations().filter(inv => this.matchesPinFilter(inv, filter)).length;
  }

  copyPin(pin: string | null) {
    if (pin) navigator.clipboard.writeText(pin);
  }

  async approvePin(inv: VisitorInvitation) {
    try {
      // PINs are unique; retry on the rare collision
      for (let attempt = 0; attempt < 5; attempt++) {
        const pin = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
        try {
          await this.supabaseService.approveVisitorInvitation({ id: inv.id }, pin);
          this.pinNotice.set(`Approved ${inv.visitor_name}. PIN: ${pin}`);
          this.shareInvitation.set({ ...inv, status: 'approved', pin_code: pin });
          break;
        } catch (err: any) {
          if (err?.code !== '23505' || attempt === 4) throw err;
        }
      }
      await this.loadVisitorInvitations();
    } catch (err) {
      console.error('Failed to approve PIN request:', err);
      this.error.set('Failed to approve request');
    }
  }

  async declinePin(inv: VisitorInvitation) {
    if (!confirm(`Decline the request from ${inv.visitor_name}?`)) return;
    try {
      await this.supabaseService.declineVisitorInvitation(inv.id, 'Declined by admin');
      await this.loadVisitorInvitations();
    } catch (err) {
      console.error('Failed to decline PIN request:', err);
      this.error.set('Failed to decline request');
    }
  }

  async revokePin(inv: VisitorInvitation) {
    if (!confirm(`Revoke PIN ${inv.pin_code} for ${inv.visitor_name}? It will stop working immediately.`)) return;
    try {
      await this.supabaseService.declineVisitorInvitation(inv.id, 'Revoked by admin');
      await this.loadVisitorInvitations();
    } catch (err) {
      console.error('Failed to revoke PIN:', err);
      this.error.set('Failed to revoke PIN');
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

  logSource(log: GateAccessLog): { label: string; css: string } {
    if (!log.success) return { label: 'Denied', css: 'bg-red-100 text-red-700' };
    if (log.access_type === 'request') return { label: 'Request', css: 'bg-amber-100 text-amber-700' };
    if (log.access_type === 'admin') return { label: 'Admin Open', css: 'bg-purple-100 text-purple-700' };
    return { label: 'PIN Access', css: 'bg-blue-100 text-blue-700' };
  }

  openGateMessage = signal<{ ok: boolean; text: string } | null>(null);

  async openGate(gateId: string) {
    if (this.cooldownActive()) return;
    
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
        clearInterval(this.cooldownInterval);
      }
    }, 1000);

    try {
      await this.supabaseService.adminOpenGate(gateId);
      this.openGateMessage.set({ ok: true, text: 'Open command sent to the gate.' });
    } catch (e) {
      this.openGateMessage.set({ ok: false, text: e instanceof Error ? e.message : 'Could not open the gate.' });
    }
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
