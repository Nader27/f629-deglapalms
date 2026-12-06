import { Component, inject, signal, OnInit } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SupabaseService } from './services/supabase.service';

@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App implements OnInit {
  protected readonly title = signal('f629-deglapalms-app');
  private supabase = inject(SupabaseService);

  ngOnInit() {
    // Initialize session on app startup
    this.supabase.ensureInitialized().catch(() => {
      // Session restoration failed, user will need to log in
    });
  }
}
