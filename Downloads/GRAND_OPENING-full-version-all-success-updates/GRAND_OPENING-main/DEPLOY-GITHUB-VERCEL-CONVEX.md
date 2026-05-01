# Tutorial Deploy NSO Web: GitHub + Vercel + Convex

Panduan ini untuk project `GRAND_OPENING-convex-revamp` yang sudah memakai Next.js + Convex. Tidak perlu Supabase SQL lagi.

## 1. Persiapan di laptop

Install aplikasi berikut:

1. Node.js LTS / Node 20+
2. Git
3. VS Code
4. Akun GitHub
5. Akun Vercel
6. Akun Convex

Buka folder project di VS Code, lalu buka Terminal.

```powershell
cd "C:\Projects\GRAND_OPENING-convex-revamp-v5\GRAND_OPENING-main"
npm install
```

Jika `npm install` gagal dengan error SSL, pindahkan project ke folder pendek seperti `C:\Projects`, matikan VPN/proxy, coba hotspot HP, lalu ulangi `npm install --no-audit --no-fund`.

## 2. Setup Convex lokal

Jalankan Convex di Terminal 1:

```powershell
npx convex dev
```

Saat pertama kali, Convex akan meminta login, membuat project, dan menulis `.env.local` berisi:

```env
CONVEX_DEPLOYMENT=...
NEXT_PUBLIC_CONVEX_URL=https://...convex.cloud
NEXT_PUBLIC_CONVEX_SITE_URL=https://...convex.site
```

Biarkan Terminal 1 tetap menyala.

Buka Terminal 2 untuk web:

```powershell
cd "C:\Projects\GRAND_OPENING-convex-revamp-v5\GRAND_OPENING-main"
npm run dev
```

Buka browser:

```text
http://localhost:3000
```

Tambahkan juga di `.env.local`:

```env
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

`NEXT_PUBLIC_APP_URL` dipakai untuk generate link/QR audience, timer customer, checklist, dan sisa produk.

## 3. Upload project ke GitHub

Buat repository baru di GitHub, misalnya:

```text
nso-grand-opening-web
```

Jangan centang README jika folder project sudah punya README.

Di VS Code Terminal:

```powershell
cd "C:\Projects\GRAND_OPENING-convex-revamp-v5\GRAND_OPENING-main"
git init
git add .
git commit -m "Initial deploy NSO Convex revamp"
git branch -M main
git remote add origin https://github.com/USERNAME/nso-grand-opening-web.git
git push -u origin main
```

Ganti `USERNAME` dengan username GitHub kamu.

Pastikan file berikut tidak ikut commit:

```text
node_modules
.next
.env.local
.env
.vercel
.convex
```

File tersebut sudah ada di `.gitignore`.

## 4. Buat production database Convex

Masuk ke Convex Dashboard.

1. Buka project Convex kamu.
2. Pilih deployment **Production**.
3. Buka **Settings**.
4. Buka bagian **URL and Deploy Key**.
5. Klik **Generate Production Deploy Key**.
6. Copy deploy key tersebut.

Catatan penting: data di Convex Development dan Production terpisah. Data testing lokal tidak otomatis masuk ke Production.

## 5. Deploy ke Vercel

Masuk ke Vercel Dashboard.

1. Klik **Add New Project**.
2. Pilih repository GitHub project NSO.
3. Framework akan terdeteksi sebagai **Next.js**.
4. Root Directory:
   - Kalau GitHub repo langsung berisi `package.json`, biarkan default.
   - Kalau repo berisi folder `GRAND_OPENING-main`, pilih Root Directory `GRAND_OPENING-main`.
5. Buka bagian **Build and Output Settings**.
6. Override **Build Command** menjadi:

```bash
npx convex deploy --cmd-url-env-var-name NEXT_PUBLIC_CONVEX_URL --cmd "npm run build"
```

7. Install Command biarkan:

```bash
npm install
```

8. Tambahkan Environment Variables untuk **Production**:

```env
CONVEX_DEPLOY_KEY=<paste production deploy key dari Convex>
NEXT_PUBLIC_APP_URL=https://nama-project-anda.vercel.app
```

`NEXT_PUBLIC_CONVEX_URL` tidak perlu diisi manual jika build command memakai `npx convex deploy --cmd-url-env-var-name NEXT_PUBLIC_CONVEX_URL --cmd "npm run build"`, karena Convex akan mengisi URL production saat build.

9. Klik **Deploy**.

Setelah deploy pertama selesai, copy URL Vercel final, misalnya:

```text
https://nso-grand-opening-web.vercel.app
```

Pastikan Environment Variable `NEXT_PUBLIC_APP_URL` sama dengan URL tersebut, lalu klik **Redeploy**.

## 6. Alur update setelah ada revamp baru

Setiap kali ada perubahan code:

```powershell
git add .
git commit -m "Update revamp NSO"
git push
```

Vercel akan otomatis deploy ulang. Build command Convex akan ikut push function/schema Convex production.

## 7. Troubleshooting cepat

### Error: Could not resolve `convex/server`

Artinya `npm install` belum berhasil atau `node_modules` rusak. Jalankan:

```powershell
taskkill /F /IM node.exe
Remove-Item -Recurse -Force node_modules -ErrorAction SilentlyContinue
Remove-Item -Force package-lock.json -ErrorAction SilentlyContinue
npm cache clean --force
npm install --no-audit --no-fund
```

### Error Vercel: Missing `CONVEX_DEPLOY_KEY`

Masuk Vercel Project > Settings > Environment Variables, tambahkan `CONVEX_DEPLOY_KEY` untuk Production.

### QR masih membuka `localhost`

Update `NEXT_PUBLIC_APP_URL` di Vercel menjadi domain production, lalu Redeploy.

### Data lokal tidak muncul di website production

Normal. Convex Development dan Production database terpisah. Input data ulang di production, atau lakukan migrasi/import manual jika dibutuhkan.

### Checklist / sisa produk belum bisa diisi crew

Aktifkan dulu dari dashboard fasilitator:

- Section 6 untuk Checklist Kesiapan NSO
- Section Sisa Produk untuk input sisa produk

