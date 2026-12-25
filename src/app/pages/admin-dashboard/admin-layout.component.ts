import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AdminNotificationsBellComponent } from './admin-notifications-bell.component';

@Component({
  selector: 'app-admin-layout',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet, AdminNotificationsBellComponent],
  template: `
    <div class="min-h-screen bg-slate-100">
      <header class="bg-white border-b border-slate-200 shadow-sm mb-6">
        <div class="bar flex items-stretch gap-3">
          <a routerLink="/" class="home flex-1 min-w-0 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold flex items-center justify-center gap-2 transition shadow-sm">
            <span>🏠</span><span class="truncate">View Public Page</span>
          </a>
          <app-admin-notifications-bell />
        </div>

        <nav class="bar nav grid grid-cols-3 gap-2">
          <a routerLink="/admin/residents" routerLinkActive="active" class="tab">
            <span class="icon">👥</span>
            <span class="min-w-0"><span class="title">Residents</span><span class="sub">Manage apartments</span></span>
          </a>
          <a routerLink="/admin/finance" routerLinkActive="active" class="tab tab-green">
            <span class="icon">💰</span>
            <span class="min-w-0"><span class="title">Finance</span><span class="sub">Income &amp; expenses</span></span>
          </a>
          <a routerLink="/admin/gate-qr" routerLinkActive="active" class="tab tab-orange">
            <span class="icon">🔐</span>
            <span class="min-w-0"><span class="title">Gate Control</span><span class="sub">QR &amp; PIN management</span></span>
          </a>
        </nav>
      </header>

      <router-outlet />
    </div>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }

    .bar { padding: clamp(0.5rem, 2.5cqw, 1.5rem); }
    .nav { padding-top: 0; }
    .home { padding: clamp(0.5rem, 1.6cqw, 0.9rem) 1rem; font-size: clamp(0.8rem, 1.2cqw + 0.55rem, 1.125rem); }

    .tab {
      --accent: 37 99 235;
      display: flex; align-items: center; justify-content: center;
      gap: clamp(0.35rem, 1.2cqw, 0.9rem);
      padding: clamp(0.4rem, 1.4cqw, 1rem) clamp(0.35rem, 1.2cqw, 1rem);
      border-radius: 0.75rem;
      border: 1px solid rgb(226 232 240);
      background: rgb(248 250 252);
      color: rgb(30 41 59);
      transition: background-color .15s, border-color .15s, box-shadow .15s;
      min-width: 0;
    }
    .tab:hover { background: rgb(var(--accent) / 0.08); border-color: rgb(var(--accent) / 0.5); }
    .tab-green { --accent: 22 163 74; }
    .tab-orange { --accent: 234 88 12; }
    .tab.active {
      background: rgb(var(--accent) / 0.12);
      border-color: rgb(var(--accent));
      box-shadow: 0 0 0 2px rgb(var(--accent) / 0.25), inset 0 -3px 0 rgb(var(--accent));
      color: rgb(var(--accent));
    }
    .icon { font-size: clamp(1.1rem, 2.4cqw + 0.4rem, 2rem); line-height: 1; }
    .title { display: block; font-weight: 600; font-size: clamp(0.72rem, 1.1cqw + 0.5rem, 1.05rem); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sub { display: none; font-size: clamp(0.65rem, 0.7cqw + 0.4rem, 0.8rem); color: rgb(100 116 139); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tab.active .sub { color: rgb(var(--accent) / 0.8); }
    @container (min-width: 640px) { .sub { display: block; } }
    @container (max-width: 420px) { .icon { display: none; } }
  `],
})
export class AdminLayoutComponent {}
