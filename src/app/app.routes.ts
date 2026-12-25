import { Routes } from '@angular/router';
import { authGuard } from './guards/auth.guard';

export const routes: Routes = [
  // Public Resident View
  {
    path: '',
    loadComponent: () => import('./pages/resident-view/resident.component').then(m => m.ResidentComponent)
  },

  // Public Gate Access (dynamic route)
  {
    path: 'gate/:id',
    loadComponent: () => import('./pages/gate/gate-access.component').then(m => m.GateAccessComponent)
  },

  // Invitation link: camera scan with the PIN embedded in the URL (/scan?pin=123456)
  {
    path: 'scan',
    loadComponent: () => import('./pages/gate/gate-scan.component').then(m => m.GateScanComponent)
  },

  // Admin Login
  {
    path: 'admin/login',
    loadComponent: () => import('./pages/admin-login/login.component').then(m => m.LoginComponent)
  },

  // Protected Admin Portal
  {
    path: 'admin',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/admin-dashboard/admin-layout.component').then(m => m.AdminLayoutComponent),
    children: [
      {
        path: 'residents',
        loadComponent: () => import('./pages/admin-dashboard/manage-residents.component').then(m => m.ManageResidentsComponent)
      },
      { path: 'visitors', redirectTo: 'gate-qr', pathMatch: 'full' },
      { path: 'notifications', redirectTo: 'residents', pathMatch: 'full' },
      { path: 'pending-approvals', redirectTo: 'residents', pathMatch: 'full' },
      {
        path: 'gate-qr',
        loadComponent: () => import('./pages/admin-dashboard/gate-qr-management.component').then(m => m.GateQrManagementComponent)
      },
      {
        path: 'finance',
        loadComponent: () => import('./pages/admin-dashboard/manage-finance.component').then(m => m.ManageFinanceComponent)
      },
      { path: 'gate-cards', redirectTo: 'gate-qr', pathMatch: 'full' },
      { path: '', redirectTo: 'residents', pathMatch: 'full' }
    ]
  },

  // Protected Resident Portal
  {
    path: 'resident',
    canActivate: [authGuard],
    children: [
      {
        path: 'visitors',
        loadComponent: () => import('./pages/resident-view/resident-visitors.component').then(m => m.ResidentVisitorsComponent)
      },
      { path: '', redirectTo: 'visitors', pathMatch: 'full' }
    ]
  },
  { path: '**', redirectTo: '' }
];