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

  // Admin Login
  {
    path: 'admin/login',
    loadComponent: () => import('./pages/admin-login/login.component').then(m => m.LoginComponent)
  },

  // Protected Admin Portal
  {
    path: 'admin',
    canActivate: [authGuard],
    children: [
      {
        path: 'residents',
        loadComponent: () => import('./pages/admin-dashboard/manage-residents.component').then(m => m.ManageResidentsComponent)
      },
      {
        path: 'finance',
        loadComponent: () => import('./pages/admin-dashboard/manage-finance.component').then(m => m.ManageFinanceComponent)
      },
      {
        path: 'gate-cards',
        loadComponent: () => import('./pages/admin-dashboard/manage-gate-cards.component').then(m => m.ManageGateCardsComponent)
      },
      { path: '', redirectTo: 'residents', pathMatch: 'full' }
    ]
  },
  { path: '**', redirectTo: '' }
];