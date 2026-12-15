import { Routes } from "@angular/router";
import { inject } from "@angular/core";
import { Router } from "@angular/router";
import { AuthService } from "./core/auth.service";

const authGuard = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.isAuthenticated()) return true;
  return router.createUrlTree(["/login"]);
};

const adminGuard = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isAuthenticated()) return router.createUrlTree(["/login"]);
  if (!auth.isAdmin()) return router.createUrlTree(["/"]);
  return true;
};

const guestGuard = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.isAuthenticated()) return router.createUrlTree(["/"]);
  return true;
};

export const routes: Routes = [
  {
    path: "login",
    title: "ورود به رایان‌ای‌آی",
    canActivate: [guestGuard],
    loadComponent: () => import("./pages/auth-page.component").then((m) => m.AuthPageComponent),
  },
  {
    path: "",
    canActivate: [authGuard],
    loadComponent: () => import("./layout/shell.component").then((m) => m.ShellComponent),
    children: [
      {
        path: "",
        title: "گفت‌وگو — رایان‌ای‌آی",
        loadComponent: () => import("./pages/chat-page.component").then((m) => m.ChatPageComponent),
      },
      {
        path: "workspace",
        title: "فضای کاری و مصرف — رایان‌ای‌آی",
        loadComponent: () => import("./pages/workspace-page.component").then((m) => m.WorkspacePageComponent),
      },
      {
        path: "pricing",
        title: "پلن‌ها و قیمت‌گذاری — رایان‌ای‌آی",
        loadComponent: () => import("./pages/pricing-page.component").then((m) => m.PricingPageComponent),
      },
      {
        path: "admin",
        title: "مدیریت — رایان‌ای‌آی",
        canActivate: [adminGuard],
        loadComponent: () => import("./pages/admin-page.component").then((m) => m.AdminPageComponent),
      },
    ],
  },
  { path: "**", redirectTo: "" },
];
