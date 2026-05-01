# Regional Bestie NSO Report

Web app Next.js untuk input report NSO FamilyMart. Backend sudah dipindahkan dari Supabase ke Convex, sehingga tidak perlu SQL Supabase lagi.

## Halaman utama

```text
/                                      Landing page
/facilitator                           History store + Create New NSO
/facilitator/[id]                      Dashboard input Fasilitator
/facilitator/[id]/products             Setting Produk & Export Produk
/facilitator/[id]/checklist            Setting Checklist Kesiapan NSO
/audience/[token]                      Form Peserta/Audience via QR token
/timer/[token]                         Timer Customer via QR token
/checklist/[token]                     Checklist Kesiapan NSO Store
/leftover/[token]                      Input Sisa Produk Store
/report/[id]                           Preview dan download PDF
```

## Setup lokal

```bash
npm install
npx convex dev
npm run dev
```

Gunakan 2 terminal: Terminal 1 untuk `npx convex dev`, Terminal 2 untuk `npm run dev`.

`.env.local` minimal:

```env
NEXT_PUBLIC_CONVEX_URL=https://<deployment>.convex.cloud
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

## Deploy GitHub + Vercel + Convex

Ikuti file panduan:

```text
DEPLOY-GITHUB-VERCEL-CONVEX.md
```

Build command Vercel yang direkomendasikan:

```bash
npx convex deploy --cmd-url-env-var-name NEXT_PUBLIC_CONVEX_URL --cmd "npm run build"
```

Environment variable Vercel Production:

```env
CONVEX_DEPLOY_KEY=<production deploy key dari Convex>
NEXT_PUBLIC_APP_URL=https://domain-vercel-anda.vercel.app
```

## Catatan data

Data NSO disimpan di table Convex `stores`, field `reportData` JSON. Development dan Production Convex terpisah, jadi data testing lokal tidak otomatis masuk ke production.
