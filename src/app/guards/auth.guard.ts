import { PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CanActivateFn, Router } from '@angular/router';
import { SupabaseService } from '../services/supabase.service';

export const authGuard: CanActivateFn = async () => {
    // The server has no access to the browser's localStorage session; the guard re-runs in the browser after hydration.
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return true;
    const supabase = inject(SupabaseService);
    const router = inject(Router);
    await supabase.ensureInitialized();
    const session = await supabase.getSession();
    if (session) return true;
    router.navigate(['/admin/login']);
    return false;
};
