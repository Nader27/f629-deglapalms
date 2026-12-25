import { Injectable, inject } from '@angular/core';
import { createClient, SupabaseClient, RealtimeChannel } from '@supabase/supabase-js';
import { environment } from '../../environments/environment';
import { Apartment, GateCard, ResidentInfoApproval, StaffRole, normalizeApartmentNumber, normalizeGateCardId } from '../models/building';
import { AppSettings, DEFAULT_SETTINGS } from '../models/settings';
import { PaymentCollection, isFullyPaid, normalizeCollection } from '../models/payments';
import { Gate, VisitorInvitation, GateAccessLog, GateAccessRequest, CreateVisitorInvitationRequest, ApproveInvitationRequest, generatePin } from '../models/visitor-access';
import { SessionService } from './session.service';
import { TurnstileService } from './turnstile.service';

const GATE_CARD_COLUMNS = 'id, card_id, apt_number, staff_role, is_blocked, created_at';
const GATE_ACCESS_REQUEST_COLUMNS = 'id, gate_id, status, created_at, expires_at, decided_at';
const COLLECTION_COLUMNS = 'id, name_en, name_ar, amount, is_active';

export interface GateWebhookStatus {
    gate_id: string;
    name: string;
    configured: boolean;
    url: string | null;
    secret_configured: boolean;
}

export interface Transaction {
    id?: string;
    type: 'income' | 'expense';
    amount: number;
    title: string;
    apt_number?: string | null;
    receipt_url?: string | null;
    created_at?: string;
}

@Injectable({ providedIn: 'root' })
export class SupabaseService {
    client: SupabaseClient = createClient(environment.supabaseUrl, environment.supabaseKey);
    private sessionService: SessionService | undefined;
    private turnstile = new TurnstileService();
    private initializePromise: Promise<void> | null = null;

    constructor() {
        try {
            this.sessionService = inject(SessionService, { optional: true }) || undefined;
        } catch {
            this.sessionService = undefined;
        }
    }

    /**
     * Initialize authentication by restoring session if available.
     * This is called automatically on first use.
     */
    async ensureInitialized(): Promise<void> {
        if (!this.initializePromise) {
            this.initializePromise = this.doInitializeAuth();
        }
        return this.initializePromise;
    }

    private async doInitializeAuth(): Promise<void> {
        if (!this.sessionService) return;
        const savedSession = this.sessionService.loadSession();
        if (savedSession) {
            await this.client.auth.setSession(savedSession);
        }
        // Keep the stored copy current: refresh tokens rotate, so a stale copy would force a re-login.
        this.client.auth.onAuthStateChange((event, session) => {
            if (event === 'TOKEN_REFRESHED' && session) this.sessionService?.saveSession(session);
        });
    }

    // --- Auth ---
    async login(email: string, password: string) {
        await this.ensureInitialized();
        const result = await this.client.auth.signInWithPassword({ email, password });
        if (result.data.session && this.sessionService) {
            this.sessionService.saveSession(result.data.session);
        }
        return result;
    }

    async logout() {
        await this.ensureInitialized();
        const result = await this.client.auth.signOut();
        if (this.sessionService) {
            this.sessionService.clearSession();
        }
        return result;
    }

    async getUser() {
        const { data } = await this.client.auth.getUser();
        return data.user;
    }

    async getSession() {
        const { data } = await this.client.auth.getSession();
        return data.session;
    }

    // --- Apartments ---
    async getApartments(): Promise<Apartment[]> {
        const { data, error } = await this.client.from('apartments').select('*');
        if (error) throw error;
        return data ?? [];
    }

    async getApartmentPhones(): Promise<{ apt_number: string; resident_phone: string | null; owner_phone: string | null }[]> {
        const { data, error } = await this.client.from('apartments').select('apt_number, resident_phone, owner_phone');
        if (error) throw error;
        return data ?? [];
    }

    async upsertApartments(apartments: Apartment[]) {
        const { error } = await this.client.from('apartments').upsert(apartments, { onConflict: 'apt_number' });
        if (error) throw error;
    }

    async updateApartment(aptNumber: string, patch: Partial<Apartment>): Promise<Apartment> {
        const { data, error } = await this.client
            .from('apartments')
            .update({ ...patch, updated_at: new Date().toISOString() })
            .eq('apt_number', aptNumber)
            .select();
        if (error) throw error;
        return data![0];
    }

    togglePaymentStatus(aptNumber: string, hasPaid: boolean) {
        return this.updateApartment(aptNumber, { has_paid: hasPaid });
    }

    async syncApartmentPaymentStatus(aptNumber: string, collections: readonly PaymentCollection[]): Promise<Apartment> {
        const { data, error } = await this.client
            .from('transactions')
            .select('amount')
            .eq('apt_number', aptNumber)
            .eq('type', 'income');
        if (error) throw error;
        const incomeTotal = (data ?? []).reduce(
            (sum: number, transaction: { amount: number | string }) => sum + Number(transaction.amount),
            0,
        );
        return this.updateApartment(aptNumber, { has_paid: isFullyPaid(incomeTotal, collections) });
    }

    // --- Resident information approvals ---
    async getInfoApprovals(): Promise<ResidentInfoApproval[]> {
        const { data, error } = await this.client
            .from('resident_info_approvals')
            .select('*')
            .order('created_at', { ascending: true });
        if (error) throw error;
        return data ?? [];
    }

    async submitInfoApproval(approval: ResidentInfoApproval): Promise<ResidentInfoApproval> {
        const { error } = await this.client
            .from('resident_info_approvals')
            .upsert(approval, { onConflict: 'apt_number' });
        if (error) throw error;
        this.pushNotify('residents', approval.apt_number);
        return approval;
    }

    async approveInfoRequest(approval: ResidentInfoApproval): Promise<Apartment> {
        const updated = await this.updateApartment(approval.apt_number, {
            resident_name: approval.resident_name ?? '',
            resident_phone: approval.resident_phone ?? '',
            owner_name: approval.owner_name ?? '',
            owner_phone: approval.owner_phone ?? '',
            is_rented: approval.is_rented,
        });
        await this.deleteInfoApproval(approval.id!);
        return updated;
    }

    async deleteInfoApproval(id: string) {
        const { error } = await this.client.from('resident_info_approvals').delete().eq('id', id);
        if (error) throw error;
    }

    // --- Finance ---
    async getTransactions(): Promise<Transaction[]> {
        const { data, error } = await this.client
            .from('transactions')
            .select('*')
            .order('created_at', { ascending: false });
        if (error) throw error;
        return data ?? [];
    }

    async addTransaction(transaction: Transaction): Promise<Transaction> {
        const { data, error } = await this.client.from('transactions').insert([transaction]).select();
        if (error) throw error;
        return data![0];
    }

    async updateTransaction(id: string, patch: Partial<Transaction>): Promise<Transaction> {
        const { data, error } = await this.client.from('transactions').update(patch).eq('id', id).select();
        if (error) throw error;
        return data![0];
    }

    async deleteTransaction(id: string) {
        const { error } = await this.client.from('transactions').delete().eq('id', id);
        if (error) throw error;
    }

    async uploadReceipt(file: File): Promise<string> {
        const path = `${Date.now()}_${file.name}`;
        const { error } = await this.client.storage.from('receipts').upload(path, file);
        if (error) throw error;
        const { data } = this.client.storage.from('receipts').getPublicUrl(path);
        return data.publicUrl;
    }

    // --- Settings ---
    async getSettings(): Promise<AppSettings> {
        const { data, error } = await this.client.from('app_settings').select('payment_url, whatsapp_url').eq('id', true).maybeSingle();
        if (error || !data) return DEFAULT_SETTINGS;
        return { ...DEFAULT_SETTINGS, ...data };
    }

    async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
        const { data, error } = await this.client
            .from('app_settings')
            .upsert({ id: true, payment_url: patch.payment_url ?? null, whatsapp_url: patch.whatsapp_url ?? null }, { onConflict: 'id' })
            .select('payment_url, whatsapp_url');
        if (error) throw error;
        return { ...DEFAULT_SETTINGS, ...data![0] };
    }

    async getGateAccessTimeout(): Promise<number> {
        const { data } = await this.client.from('app_settings').select('gate_access_timeout_minutes').eq('id', true).maybeSingle();
        return data?.gate_access_timeout_minutes ?? 30;
    }

    async setGateAccessTimeout(minutes: number): Promise<number> {
        const { data, error } = await this.client
            .from('app_settings')
            .update({ gate_access_timeout_minutes: minutes })
            .eq('id', true)
            .select('gate_access_timeout_minutes')
            .single();
        if (error) throw error;
        return data.gate_access_timeout_minutes;
    }

    async getGateWebhookStatus(): Promise<GateWebhookStatus[]> {
        const { data: { session } } = await this.client.auth.getSession();
        const res = await fetch('/api/admin/gate-webhooks', {
            headers: { Authorization: `Bearer ${session?.access_token ?? ''}` },
        });
        if (!res.ok) throw new Error(`Webhook status request failed (${res.status})`);
        return (await res.json()).data as GateWebhookStatus[];
    }

    async adminOpenGate(gateId: string): Promise<void> {
        const { data: { session } } = await this.client.auth.getSession();
        const res = await fetch(`/api/admin/gates/${encodeURIComponent(gateId)}/open`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${session?.access_token ?? ''}` },
        });
        if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            throw new Error(body.error ?? `Open gate failed (${res.status})`);
        }
    }

    async getGateSupportWhatsapp(): Promise<string> {
        const { data } = await this.client.from('app_settings').select('gate_support_whatsapp').eq('id', true).maybeSingle();
        return data?.gate_support_whatsapp ?? '';
    }

    async setGateSupportWhatsapp(value: string): Promise<string> {
        const { data, error } = await this.client
            .from('app_settings')
            .update({ gate_support_whatsapp: value.trim() || null })
            .eq('id', true)
            .select('gate_support_whatsapp')
            .single();
        if (error) throw error;
        return data.gate_support_whatsapp ?? '';
    }

    // --- Payment collections ---
    async getPaymentCollections(): Promise<PaymentCollection[]> {
        const { data, error } = await this.client
            .from('payment_collections')
            .select(COLLECTION_COLUMNS)
            .order('id', { ascending: true });
        if (error) throw error;
        return (data ?? []).map(normalizeCollection);
    }

    async upsertPaymentCollection(collection: PaymentCollection): Promise<PaymentCollection> {
        const { data, error } = await this.client
            .from('payment_collections')
            .upsert({
                id: collection.id,
                name_en: collection.name_en.trim(),
                name_ar: collection.name_ar.trim(),
                amount: collection.amount,
                is_active: collection.is_active,
            }, { onConflict: 'id' })
            .select(COLLECTION_COLUMNS)
            .single();
        if (error) throw error;
        return normalizeCollection(data);
    }

    async deletePaymentCollection(id: number): Promise<void> {
        const { error } = await this.client.from('payment_collections').delete().eq('id', id);
        if (error) throw error;
    }

    // --- Gates & Visitor Invitations ---
    async getGates(): Promise<Gate[]> {
        const { data, error } = await this.client
            .from('gates')
            .select('id, name, created_at, updated_at')
            .order('name', { ascending: true });
        if (error) throw error;
        return (data ?? []) as Gate[];
    }

    async createVisitorInvitation(request: CreateVisitorInvitationRequest): Promise<VisitorInvitation> {
        const body = await this.postPublic('/api/visitor-invitations', {
            apartment_number: request.apartment_number,
            visitor_name: request.visitor_name,
            gate_id: request.gate_id,
            date_from: request.date_from,
            date_to: request.date_to,
            max_entries: request.max_entries,
        });
        return {
            id: (body.data as { id: string }).id,
            ...request,
            entries_used: 0,
            status: 'pending',
            pin_code: null,
            created_at: new Date().toISOString(),
        } as unknown as VisitorInvitation;
    }

    /** Anonymous submissions go through the server, which verifies a Turnstile token before writing. */
    private async postPublic(url: string, payload: Record<string, unknown>): Promise<{ data?: unknown }> {
        const token = await this.turnstile.getToken();
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, token }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.success) throw new Error(body.error ?? 'Request failed');
        return body;
    }

    async getVisitorInvitations(status?: string): Promise<VisitorInvitation[]> {
        let query = this.client
            .from('visitor_invitations')
            .select('id, apartment_number, visitor_name, gate_id, pin_code, date_from, date_to, max_entries, entries_used, status, created_at, created_by, reviewed_at, reviewed_by, decline_reason');
        if (status) {
            query = query.eq('status', status);
        }
        const { data, error } = await query.order('created_at', { ascending: false });
        if (error) throw error;
        return (data ?? []) as VisitorInvitation[];
    }

    // --- Gate access requests (visitor asks the admin to open the gate; valid for 30 minutes) ---
    async createGateAccessRequest(gateId: string): Promise<GateAccessRequest> {
        const body = await this.postPublic('/api/gate-access-requests', { gate_id: gateId });
        return body.data as GateAccessRequest;
    }

    // --- Web Push: admin devices subscribe; the server pushes when a request is created ---
    async savePushSubscription(sub: { endpoint: string; p256dh: string; auth: string }) {
        const { error } = await this.client.from('push_subscriptions').upsert(sub, { onConflict: 'endpoint' });
        if (error) throw error;
    }

    /** Fire-and-forget: the in-page realtime notification still covers foreground admins. */
    private pushNotify(kind: 'access' | 'visitors' | 'residents', ref: string) {
        if (typeof fetch === 'undefined') return;
        fetch('/api/push-notify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ kind, ref }),
        }).catch(() => undefined);
    }

    async getGateAccessRequest(id: string): Promise<GateAccessRequest | null> {
        const { data, error } = await this.client
            .from('gate_access_requests')
            .select(GATE_ACCESS_REQUEST_COLUMNS)
            .eq('id', id)
            .maybeSingle();
        if (error) throw error;
        return (data ?? null) as GateAccessRequest | null;
    }

    async getPendingGateAccessRequests(): Promise<GateAccessRequest[]> {
        const { data, error } = await this.client
            .from('gate_access_requests')
            .select(GATE_ACCESS_REQUEST_COLUMNS)
            .eq('status', 'pending')
            .gt('expires_at', new Date().toISOString())
            .order('created_at', { ascending: false });
        if (error) throw error;
        return (data ?? []) as GateAccessRequest[];
    }

    async decideGateAccessRequest(id: string, status: 'approved' | 'declined'): Promise<GateAccessRequest> {
        const user = await this.getUser();
        const { data, error } = await this.client
            .from('gate_access_requests')
            .update({ status, decided_at: new Date().toISOString(), decided_by: user?.id, decided_by_email: user?.email ?? null })
            .eq('id', id)
            .eq('status', 'pending')
            .gt('expires_at', new Date().toISOString())
            .select(GATE_ACCESS_REQUEST_COLUMNS)
            .single();
        if (error) throw error;
        return data as GateAccessRequest;
    }

    async getPendingVisitorInvitations(): Promise<VisitorInvitation[]> {
        return this.getVisitorInvitations('pending');
    }

    async createApprovedVisitorPin(request: CreateVisitorInvitationRequest): Promise<VisitorInvitation> {
        const user = await this.getUser();
        // PINs are unique; retry on the rare collision
        for (let attempt = 0; attempt < 5; attempt++) {
            const pin = generatePin();
            const { data, error } = await this.client
                .from('visitor_invitations')
                .insert({
                    ...request,
                    entries_used: 0,
                    status: 'approved',
                    pin_code: pin,
                    created_by: user?.id,
                    reviewed_at: new Date().toISOString(),
                    reviewed_by: user?.id,
                    reviewed_by_email: user?.email ?? null,
                })
                .select('id, apartment_number, visitor_name, gate_id, pin_code, date_from, date_to, max_entries, entries_used, status, created_at, created_by, reviewed_at, reviewed_by, decline_reason')
                .single();
            if (!error) return data as VisitorInvitation;
            if (error.code !== '23505') throw error;
        }
        throw new Error('Could not generate a unique PIN');
    }

    async updateVisitorInvitation(id: string, fields: CreateVisitorInvitationRequest): Promise<void> {
        const { error } = await this.client.from('visitor_invitations').update(fields).eq('id', id);
        if (error) throw error;
    }

    async approveVisitorInvitation(request: ApproveInvitationRequest, pinCode: string): Promise<VisitorInvitation> {
        const user = await this.getUser();
        const { data, error } = await this.client
            .from('visitor_invitations')
            .update({
                status: 'approved',
                pin_code: pinCode,
                reviewed_at: new Date().toISOString(),
                reviewed_by: user?.id,
                reviewed_by_email: user?.email ?? null,
            })
            .eq('id', request.id)
            .select('id, apartment_number, visitor_name, gate_id, pin_code, date_from, date_to, max_entries, entries_used, status, created_at, created_by, reviewed_at, reviewed_by, decline_reason')
            .single();
        if (error) throw error;
        return data as VisitorInvitation;
    }

    async declineVisitorInvitation(id: string, reason: string): Promise<VisitorInvitation> {
        const user = await this.getUser();
        const { data, error } = await this.client
            .from('visitor_invitations')
            .update({
                status: 'declined',
                decline_reason: reason,
                reviewed_at: new Date().toISOString(),
                reviewed_by: user?.id,
                reviewed_by_email: user?.email ?? null,
            })
            .eq('id', id)
            .select('id, apartment_number, visitor_name, gate_id, pin_code, date_from, date_to, max_entries, entries_used, status, created_at, created_by, reviewed_at, reviewed_by, decline_reason')
            .single();
        if (error) throw error;
        return data as VisitorInvitation;
    }

    async getVisitorInvitationByPin(pinCode: string): Promise<VisitorInvitation | null> {
        const { data, error } = await this.client
            .from('visitor_invitations')
            .select('id, apartment_number, visitor_name, gate_id, pin_code, date_from, date_to, max_entries, entries_used, status, created_at, created_by, reviewed_at, reviewed_by, decline_reason')
            .eq('pin_code', pinCode)
            .eq('status', 'approved')
            .single();
        if (error && error.code !== 'PGRST116') throw error; // PGRST116 = no rows found
        return (data ?? null) as VisitorInvitation | null;
    }

    async incrementVisitorInvitationUsage(invitationId: string): Promise<VisitorInvitation> {
        const { data: used, error: rpcError } = await this.client.rpc('consume_visitor_invitation', { p_id: invitationId });
        if (rpcError) throw rpcError;
        if (used === null) throw new Error('Invitation is not usable');

        const { data, error } = await this.client
            .from('visitor_invitations')
            .select('id, apartment_number, visitor_name, gate_id, pin_code, date_from, date_to, max_entries, entries_used, status, created_at, created_by, reviewed_at, reviewed_by, decline_reason')
            .eq('id', invitationId)
            .single();
        if (error) throw error;
        return data as VisitorInvitation;
    }

    async logGateAccess(log: Omit<GateAccessLog, 'id' | 'accessed_at'>): Promise<GateAccessLog> {
        const { data, error } = await this.client
            .from('gate_access_logs')
            .insert({
                gate_id: log.gate_id,
                source_id: log.source_id || null,
                apartment_number: log.apartment_number || null,
                visitor_name: log.visitor_name || null,
                pin_code: log.pin_code || null,
                success: log.success,
                error_message: log.error_message || null,
                error_code: log.error_code || null,
                ip_address: log.ip_address || null,
            })
            .select('id, gate_id, source_id, apartment_number, visitor_name, pin_code, accessed_at, success, error_message, error_code, ip_address')
            .single();
        if (error) throw error;
        return data as GateAccessLog;
    }

    async getAllGateAccessLogs(limit = 200): Promise<GateAccessLog[]> {
        const { data, error } = await this.client
            .from('gate_access_logs')
            .select('id, gate_id, source_id, apartment_number, visitor_name, pin_code, accessed_at, success, error_message, error_code, ip_address, access_type, granted_by')
            .order('accessed_at', { ascending: false })
            .limit(limit);
        if (error) throw error;
        return (data ?? []) as GateAccessLog[];
    }

    // --- Gate cards ---
    async getGateCards(): Promise<GateCard[]> {
        const { data, error } = await this.client
            .from('gate_cards')
            .select(GATE_CARD_COLUMNS)
            .order('apt_number', { ascending: true })
            .order('card_id', { ascending: true });
        if (error) throw error;
        return (data ?? []) as GateCard[];
    }

    /** Only cards that are currently assigned and not blocked (used for public apartment badges). */
    async getAssignedGateCards(): Promise<GateCard[]> {
        const { data, error } = await this.client
            .from('gate_cards')
            .select('card_id, apt_number')
            .eq('is_blocked', false)
            .not('apt_number', 'is', null)
            .order('card_id', { ascending: true });
        if (error) throw error;
        return (data ?? []) as GateCard[];
    }

    async upsertGateCards(cards: (Pick<GateCard, 'card_id' | 'apt_number'> & { staff_role?: StaffRole | null; is_blocked?: boolean })[]): Promise<GateCard[]> {
        if (!cards.length) return [];
        const normalizedCards = cards.map(card => {
            const cardId = normalizeGateCardId(card.card_id);
            if (!cardId) throw new Error(`RFID card number must contain 1 to 10 digits: ${card.card_id}`);
            const isBlocked = !!card.is_blocked;
            return {
                card_id: cardId,
                apt_number: isBlocked || card.staff_role ? null : card.apt_number,
                staff_role: isBlocked ? null : card.staff_role ?? null,
                is_blocked: isBlocked,
            };
        });
        const { data, error } = await this.client
            .from('gate_cards')
            .upsert(normalizedCards, { onConflict: 'card_id' })
            .select(GATE_CARD_COLUMNS);
        if (error) throw error;
        return (data ?? []) as GateCard[];
    }

    async addGateCard(aptNumber: string | null, cardId: string, staffRole: StaffRole | null = null): Promise<GateCard> {
        const normalizedCardId = normalizeGateCardId(cardId);
        if (!normalizedCardId) throw new Error('RFID card number must contain 1 to 10 digits.');
        const { data, error } = await this.client
            .from('gate_cards')
            .insert({ apt_number: staffRole ? null : aptNumber?.trim() || null, staff_role: staffRole, card_id: normalizedCardId })
            .select(GATE_CARD_COLUMNS)
            .single();
        if (error) throw error;
        return data as GateCard;
    }

    /** Assigns a card to an apartment or a staff role (clearing the other); pass nulls to unassign. */
    async updateGateCardAssignment(cardId: string, aptNumber: string | null, staffRole: StaffRole | null = null): Promise<GateCard> {
        const normalizedCardId = normalizeGateCardId(cardId);
        if (!normalizedCardId) throw new Error('RFID card number must contain 1 to 10 digits.');
        const normalizedApartmentNumber = staffRole || aptNumber === null ? null : normalizeApartmentNumber(aptNumber);
        if (!staffRole && aptNumber !== null && !normalizedApartmentNumber) {
            throw new Error('Apartment number must contain 1 to 3 digits.');
        }

        const { data, error } = await this.client
            .from('gate_cards')
            .update({ apt_number: normalizedApartmentNumber, staff_role: staffRole })
            .eq('card_id', normalizedCardId)
            .select(GATE_CARD_COLUMNS)
            .single();
        if (error) throw error;
        return data as GateCard;
    }

    /** Blocking (lost/stolen) always unassigns the card from its apartment or staff holder; unblocking leaves it unassigned. */
    async setGateCardBlocked(cardId: string, blocked: boolean): Promise<GateCard> {
        const normalizedCardId = normalizeGateCardId(cardId);
        if (!normalizedCardId) throw new Error('RFID card number must contain 1 to 10 digits.');
        const { data, error } = await this.client
            .from('gate_cards')
            .update({ is_blocked: blocked, apt_number: null, staff_role: null })
            .eq('card_id', normalizedCardId)
            .select(GATE_CARD_COLUMNS)
            .single();
        if (error) throw error;
        return data as GateCard;
    }

    async deleteGateCard(id: string): Promise<void> {
        const { error } = await this.client.from('gate_cards').delete().eq('id', id);
        if (error) throw error;
    }

    // --- Real-time Subscriptions ---
    /**
     * Subscribe to changes in visitor invitations (for admin).
     * Returns a Supabase RealtimeChannel subscription.
     */
    subscribeToVisitorInvitations() {
        return this.client
            .channel('visitor_invitations_changes')
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'visitor_invitations',
                },
                () => {}
            )
            .subscribe();
    }

    /**
     * Subscribe to new approval requests (pending invitations).
     * Useful for admin notifications.
     */
    subscribeToApprovalRequests() {
        return this.client
            .channel('approval_requests_changes')
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'visitor_invitations',
                    filter: 'status=eq.pending',
                },
                () => {}
            )
            .subscribe();
    }

    /**
     * Subscribe to gate access logs (real-time access events).
     */
    subscribeToGateAccessLogs(gateId?: string) {
        const channel = this.client
            .channel('gate_access_logs_changes')
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'gate_access_logs',
                    filter: gateId ? `gate_id=eq.${gateId}` : undefined,
                },
                () => {}
            )
            .subscribe();
        return channel;
    }

    /**
     * Unsubscribe from a real-time channel.
     */
    unsubscribe(channel: RealtimeChannel) {
        return this.client.removeChannel(channel);
    }
}

