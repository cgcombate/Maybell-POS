# SETUP.md — Environment & Project Initialization

## 1. Prerequisites
- Node.js `>= 20.x`
- pnpm (recommended) or npm
- Supabase project (Cloud or local Supabase CLI)

## 2. Quick Start Commands
```bash
# 1. Create Next.js app (if not yet initialized)
npx create-next-app@latest . --typescript --tailwind --eslint --app --src-dir --import-alias "@/*"

# 2. Install core dependencies
npm install @supabase/supabase-js @supabase/ssr zustand zod lucide-react

# 3. Install dev/type dependencies
npm install -D supabase
```

## 3. Environment Variables
Create `.env.local` in the project root:
```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key # Server-only! Never expose to client.
```

## 4. Database Initialization
1. Open the Supabase SQL Editor (or run via Supabase CLI migrations).
2. Execute the SQL blocks in `SCHEMA.md` in exact order:
   - Step 1: Tables & Enums
   - Step 2: Indexes
   - Step 3: Atomic RPC Functions
   - Step 4: Row-Level Security (RLS) Policies
3. Generate TypeScript types after schema is applied:
```bash
npx supabase gen types typescript --project-id <YOUR_PROJECT_ID> > src/types/database.ts
```

## 5. Recommended Folder Structure
```text
src/
├── app/
│   ├── (auth)/login/page.tsx
│   ├── (admin)/
│   │   ├── dashboard/page.tsx
│   │   ├── inventory/page.tsx
│   │   ├── transfers/page.tsx
│   │   ├── users/page.tsx
│   │   └── reports/page.tsx
│   └── (cashier)/
│       └── pos/page.tsx
├── actions/
│   ├── auth.ts
│   ├── inventory.ts
│   ├── sales.ts
│   ├── shifts.ts
│   └── transfers.ts
├── lib/
│   ├── supabase/
│   │   ├── client.ts
│   │   └── server.ts
│   └── validators/          # Zod schemas
├── store/
│   └── useCartStore.ts      # Zustand POS cart state
└── types/
    └── database.ts          # Auto-generated from Supabase
```

## 6. Verification Scripts (`package.json`)
Ensure these scripts exist so agents can self-verify:
```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "lint": "next lint",
    "typecheck": "tsc --noEmit"
  }
}
```