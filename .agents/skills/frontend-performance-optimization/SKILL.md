---
name: frontend-performance-optimization
description: Frontend performance optimization rules for React 19 + Vite dashboards in OECM Portal. Enforces React.lazy + Suspense code splitting without barrel imports, conditional modal/tab mounting, on-demand data fetching, state isolation/memoization, and strict zero-backend/zero-UI-regression guardrails.
---

# Frontend Performance Optimization Skill

This skill governs frontend performance work on React + Vite dashboards, feature pages, and modals in the **OECM Portal**.

---

## 1. Code Splitting (`React.lazy` + `Suspense`)

- Keep auth layouts, dashboard shells (`DashboardLayout`), and primary first-screen views (role dashboards, Tab 1) eager.
- Lazy-load secondary routes, heavy submodules/tabs, and modals/drawers using **direct file imports** (avoid barrel `index.js` imports that block Vite chunk splitting and trigger `INEFFECTIVE_DYNAMIC_IMPORT` warnings).
- Always wrap lazy boundaries in `<Suspense>` with lightweight skeleton fallbacks (`SkeletonRows`) matching existing styles to prevent layout shift.

## 2. Conditional Modal & Tab Mounting

- Mount heavy modals/dialogs conditionally (`{isOpen && <LazyModal ... />}`) instead of keeping them mounted with `isOpen={false}`.
- Keep Tab 1 eager and lazy-load secondary tabs so only the active view's code and effects run.

## 3. On-Demand Data Fetching

- Defer secondary tab or modal API calls until that tab/modal is activated.
- **Safeguard:** Before deferring any fetch, verify that no visible summary badge, counter, table cell, or filter dropdown on the initial view depends on that data; if anything visible uses it, keep that fetch eager.

## 4. State Isolation & Targeted Memoization

- Keep filter, search, and modal state local to the owning component to prevent root/dashboard-wide re-renders.
- Wrap derived chart, filter, and lookup arrays in `useMemo`, and stabilize handlers with `useCallback` where passed to memoized children.

## 5. Strict Guardrails & Verification

- Never alter `backend/`, Prisma schema, database migrations, API contracts, or existing UI/UX styling, layout, and behavior during performance passes.
- Verify every change with `npm --prefix frontend run build` (0 errors, 0 ineffective dynamic import warnings) and `git status --short` (confirming only intended frontend files changed).
