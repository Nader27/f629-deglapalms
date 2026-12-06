import { Component, inject, signal, OnInit } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { SupabaseService } from '../../services/supabase.service';
import { NotificationService } from '../../services/notification.service';
import { TranslationService } from '../../services/translation.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { CommonModule } from '@angular/common';

@Component({
    selector: 'app-login',
    standalone: true,
    imports: [CommonModule, ReactiveFormsModule, RouterLink, TranslatePipe],
    template: `
    <div class="min-h-screen bg-slate-900 flex items-center justify-center px-4" [attr.dir]="translationService.lang() === 'ar' ? 'rtl' : 'ltr'">
      <div class="w-full max-w-sm bg-slate-800 rounded-2xl shadow-xl p-8 border border-slate-700">
        <!-- Language Toggle -->
        <div class="flex justify-end mb-6">
          <button
            (click)="toggleLanguage()"
            class="text-xs font-medium px-3 py-1 rounded-full bg-slate-700 hover:bg-slate-600 text-slate-200 transition"
          >
            {{ translationService.lang() === 'en' ? 'العربية' : 'English' }}
          </button>
        </div>

        <h1 class="text-2xl font-bold text-white mb-1">{{ 'admin.login_title' | translate }}</h1>
        <p class="text-slate-400 text-sm mb-6">{{ 'admin.login_subtitle' | translate }}</p>

        <form [formGroup]="form" (ngSubmit)="submit()" class="space-y-4">
          <div>
            <label class="block text-sm text-slate-300 mb-1">{{ 'admin.email' | translate }}</label>
            <input type="email" formControlName="email"
              class="w-full rounded-lg bg-slate-900 border border-slate-600 text-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              [placeholder]="'admin@example.com'" />
          </div>
          <div>
            <label class="block text-sm text-slate-300 mb-1">{{ 'admin.password' | translate }}</label>
            <input type="password" formControlName="password"
              class="w-full rounded-lg bg-slate-900 border border-slate-600 text-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              placeholder="••••••••" />
          </div>

          @if (errorMessage()) {
            <p class="text-red-400 text-sm">{{ errorMessage() }}</p>
          }

          <button type="submit" [disabled]="form.invalid || loading()"
            class="w-full rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium py-2 transition">
            {{ loading() ? ('common.signing_in' | translate) : ('admin.sign_in' | translate) }}
          </button>
        </form>

        <a routerLink="/" class="block text-center text-slate-400 hover:text-slate-200 text-sm mt-6">
          ← {{ 'common.back' | translate }}
        </a>
      </div>
    </div>
  `,
})
export class LoginComponent implements OnInit {
    private fb = inject(FormBuilder);
    private supabase = inject(SupabaseService);
    private router = inject(Router);
    private notifications = inject(NotificationService);
    public translationService = inject(TranslationService);

    loading = signal(false);
    errorMessage = signal('');

    form = this.fb.group({
        email: ['', [Validators.required, Validators.email]],
        password: ['', Validators.required],
    });

    async ngOnInit() {
      // If already logged in, redirect to admin dashboard
      await this.supabase.ensureInitialized();
      const session = await this.supabase.getSession();
      if (session) {
        this.router.navigate(['/admin/residents']);
      }
    }

    toggleLanguage() {
      const newLang = this.translationService.lang() === 'en' ? 'ar' : 'en';
      this.translationService.setLanguage(newLang);
    }

    async submit() {
        if (this.form.invalid) return;
        this.loading.set(true);
        this.errorMessage.set('');

        const { email, password } = this.form.getRawValue();
        const { error } = await this.supabase.login(email!, password!);

        if (error) {
            this.loading.set(false);
            this.errorMessage.set(this.translationService.translate('admin.invalid_credentials'));
            // Clear password field on error for security
            this.form.patchValue({ password: '' });
            return;
        }

        // Request notification permission on successful login
        await this.notifications.requestNotificationPermission();

        this.loading.set(false);
        this.router.navigate(['/admin/residents']);
    }
}
