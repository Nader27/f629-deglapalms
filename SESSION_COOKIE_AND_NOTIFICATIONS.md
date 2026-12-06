# Session/Cookie Persistence & Browser Notifications Feature

## Overview
This document describes two new features added to the building management app:
1. **Session Persistence** - Automatically saves and restores admin login sessions using browser localStorage
2. **Browser Notifications** - Notifies admin when new resident info edit requests are submitted

## Features Implemented

### 1. Session Persistence

#### How It Works
- When an admin logs in, the session token is automatically saved to `localStorage`
- On app load, if a valid session exists in localStorage, it's automatically restored
- Admin users won't need to log in again on page reload or browser restart (session persists for 24 hours)
- Session is cleared when admin explicitly logs out

#### Key Files
- **[`src/app/services/session.service.ts`](/C:/Users/LabibN/repos/personal/f629-deglapalms/src/app/services/session.service.ts)** - Manages session storage in localStorage
  - `saveSession()` - Saves session token to localStorage with 24-hour expiry
  - `loadSession()` - Retrieves and validates session from localStorage
  - `clearSession()` - Clears session when logging out
  - Properly handles server-side rendering (SSR) where localStorage isn't available

- **[`src/app/services/supabase.service.ts`](/C:/Users/LabibN/repos/personal/f629-deglapalms/src/app/services/supabase.service.ts)** - Updated to integrate with SessionService
  - `ensureInitialized()` - Restores session on first auth check
  - `login()` - Saves session after successful login
  - `logout()` - Clears session on logout

- **[`src/app/guards/auth.guard.ts`](/C:/Users/LabibN/repos/personal/f629-deglapalms/src/app/guards/auth.guard.ts)** - Updated to initialize session before checking auth

- **[`src/app/app.ts`](/C:/Users/LabibN/repos/personal/f629-deglapalms/src/app/app.ts)** - App component now initializes session on startup

#### Technical Details
- Session tokens stored with key `supabase_session` in localStorage
- Session expiry tracked with `supabase_session_expiry` (24 hours from save time)
- Automatic expiry check - expired sessions are automatically cleared
- Safe for SSR - only accesses localStorage in browser context using `isPlatformBrowser`
- Optional service injection - doesn't break existing code if not provided

### 2. Browser Notifications for New Resident Info Requests

#### How It Works
- When admin logs in, they're prompted to allow browser notifications
- When a new resident info edit request is submitted (INSERT into `resident_info_approvals`), admin receives a browser notification
- Notification includes apartment number and indicates what was requested
- Uses Supabase real-time subscriptions to listen for new requests
- Notifications are tagged to group multiple notifications from the same source

#### Key Files
- **[`src/app/services/notification.service.ts`](/C:/Users/LabibN/repos/personal/f629-deglapalms/src/app/services/notification.service.ts)** - Manages browser notifications
  - `requestNotificationPermission()` - Requests user permission for notifications
  - `notify()` - Displays a browser notification
  - `subscribeToApprovalRequests()` - Sets up real-time listener for new requests
  - `unsubscribeFromApprovalRequests()` - Cleans up subscription on logout
  - `getApprovalCount()` - Gets current count of pending requests

- **[`src/app/pages/admin-login/login.component.ts`](/C:/Users/LabibN/repos/personal/f629-deglapalms/src/app/pages/admin-login/login.component.ts)** - Updated to request notification permission on successful login

- **[`src/app/pages/admin-dashboard/manage-residents.component.ts`](/C:/Users/LabibN/repos/personal/f629-deglapalms/src/app/pages/admin-dashboard/manage-residents.component.ts)** - Now subscribes to approval notifications on component init and unsubscribes on destroy

#### Technical Details
- Uses Supabase real-time `postgres_changes` channel for the `resident_info_approvals` table
- Only listens for `INSERT` events (new requests)
- Automatically reloads the approvals list when new request arrives
- Browser notification settings:
  - `requireInteraction: true` - Notification won't auto-dismiss
  - `tag: 'approval-request'` - Groups multiple notifications
  - `icon` and `badge` for visual branding
- Gracefully handles cases where browser doesn't support notifications
- Permission is requested but not required - app continues if permission is denied

## Usage

### For Users (Admin Login)
1. Admin navigates to `/admin/login` and enters credentials
2. After successful login, browser asks for notification permission
3. Admin can click "Allow" or "Deny" (both work fine)
4. Admin session is automatically restored if they reload or return later (within 24 hours)
5. When a resident submits an info request, admin receives a browser notification

### For Developers

#### Testing Session Persistence
```typescript
// Session is automatically saved on login
// To test manually:
localStorage.getItem('supabase_session') // Should contain the session JSON

// Session is automatically restored on page reload
// You can delete the session to test login flow
localStorage.removeItem('supabase_session')
```

#### Testing Notifications
```typescript
// Open browser DevTools > Application > Service Workers
// If Notification API is blocked, notifications won't show

// To test manually:
// 1. Log in as admin
// 2. Allow notifications when prompted
// 3. Submit a resident info request from another browser/app
// 4. Admin should receive a browser notification
```

## Browser Compatibility
- **Session Persistence**: Works in all modern browsers (Chrome, Firefox, Safari, Edge)
  - Requires localStorage support
  - Gracefully degrades if localStorage unavailable

- **Notifications**: 
  - Chrome, Firefox, Safari, Edge (desktop)
  - Requires HTTPS (or localhost for testing)
  - Some browsers block notifications by default
  - User must explicitly grant permission

## Security Considerations
- Session tokens are stored in `localStorage` which is accessible to JavaScript
- **This is intentional** - Supabase auth tokens are designed for public (anon) clients
- Real authorization is enforced by Supabase RLS policies on the database
- Never store sensitive data like passwords in localStorage
- Session auto-expires after 24 hours
- Logging out explicitly clears the session

## Testing
All existing tests pass (107 tests). Key test updates:
- Added `NotificationService` mock to `manage-residents.spec.ts`
- `SessionService` properly handles SSR environments during tests

## Files Modified
1. Created: `src/app/services/session.service.ts` (68 lines)
2. Created: `src/app/services/notification.service.ts` (106 lines)
3. Modified: `src/app/services/supabase.service.ts` - Added session integration
4. Modified: `src/app/guards/auth.guard.ts` - Added session initialization
5. Modified: `src/app/pages/admin-login/login.component.ts` - Request notification permission
6. Modified: `src/app/pages/admin-dashboard/manage-residents.component.ts` - Subscribe to notifications
7. Modified: `src/app/app.ts` - Initialize session on app startup
8. Modified: `src/app/pages/admin-dashboard/manage-residents.spec.ts` - Mock NotificationService

## Build Status
- ✅ All 107 tests pass
- ✅ Full build succeeds (no compilation errors)
- ⚠️ Bundle size warning: 550.62 kB vs 500 kB budget (expected - known Angular+Supabase overhead)

## Future Enhancements
- Add option to disable session persistence (privacy mode)
- Add notification history/logs
- Customize notification sounds
- Desktop app integration with native notifications
- Mobile push notifications support
