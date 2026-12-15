import { Routes } from "@angular/router";
import { inject } from "@angular/core";
import { Router } from "@angular/router";
import { AuthService } from "./core/auth.service";
import { CHAT_URL, isLandingSite } from "./core/site";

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

/** فقط روی دامنه‌ی لندینگ (rayvana.vercel.app) ریشه‌ی سایت را به صفحه‌ی کسب‌وکار می‌دهد */
const landingHostOnly = () => isLandingSite();

/**
 * روی دامنه‌ی لندینگ، مسیرهای اپ (ورود/چت/فضای کاری/…) به دامنه‌ی چت هدایت می‌شوند
 * تا هر دامنه فقط نقش خودش را داشته باشد.
 */
const redirectAppRoutesToChat = () => {
  if (!isLandingSite()) return true;
  const { pathname, search } = window.location;
  window.location.replace(`${CHAT_URL}${pathname}${search}`);
  return false;
};

const loadLanding = () => import("./pages/landing-page.component").then((m) => m.LandingPageComponent);

export const routes: Routes = [
  {
    path: "",
    pathMatch: "full",
    title: "رایوانا — هوش مصنوعی فارسی‌زبان برای کسب‌وکارها",
    canMatch: [landingHostOnly],
    loadComponent: loadLanding,
  },
  {
    path: "landing",
    title: "رایوانا — هوش مصنوعی فارسی‌زبان برای کسب‌وکارها",
    loadComponent: loadLanding,
  },
  // مسیرهای مستقیم بخش‌های لندینگ فقط روی دامنه‌ی لندینگ (اسکرول به همان بخش)
  {
    path: "pricing",
    title: "قیمت‌ها — رایوانا",
    canMatch: [landingHostOnly],
    loadComponent: loadLanding,
  },
  {
    path: "features",
    title: "امکانات — رایوانا",
    canMatch: [landingHostOnly],
    loadComponent: loadLanding,
  },
  {
    path: "faq",
    title: "سوالات متداول — رایوانا",
    canMatch: [landingHostOnly],
    loadComponent: loadLanding,
  },
  {
    path: "contact",
    title: "فروش سازمانی — رایوانا",
    canMatch: [landingHostOnly],
    loadComponent: loadLanding,
  },
  {
    path: "login",
    title: "ورود به رایوانا",
    canActivate: [redirectAppRoutesToChat, guestGuard],
    loadComponent: () => import("./pages/auth-page.component").then((m) => m.AuthPageComponent),
  },
  {
    path: "",
    canActivate: [redirectAppRoutesToChat, authGuard],
    loadComponent: () => import("./layout/shell.component").then((m) => m.ShellComponent),
    children: [
      {
        path: "",
        title: "گفت‌وگو — رایوانا",
        loadComponent: () => import("./pages/chat-page.component").then((m) => m.ChatPageComponent),
      },
      {
        path: "workspace",
        title: "فضای کاری و مصرف — رایوانا",
        loadComponent: () => import("./pages/workspace-page.component").then((m) => m.WorkspacePageComponent),
      },
      {
        path: "pricing",
        title: "پلن‌ها و قیمت‌گذاری — رایوانا",
        loadComponent: () => import("./pages/pricing-page.component").then((m) => m.PricingPageComponent),
      },
      {
        path: "admin",
        title: "مدیریت — رایوانا",
        canActivate: [adminGuard],
        loadComponent: () => import("./pages/admin-page.component").then((m) => m.AdminPageComponent),
      },
      {
        path: "admin/control",
        title: "کنترل رایوانا",
        canActivate: [adminGuard],
        loadComponent: () => import("./pages/admin-settings-page.component").then((m) => m.AdminSettingsPageComponent),
      },
    ],
  },
  {
    path: "**",
    canMatch: [landingHostOnly],
    redirectTo: "",
  },
  { path: "**", redirectTo: "" },
];
