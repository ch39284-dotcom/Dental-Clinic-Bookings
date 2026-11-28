# Clinic Appointment Automation — Vercel Deployable Version

Real code (Vite + React), not a Muse artifact. Host it on Vercel and a
customer can open it in a browser with **no Muse account**.

## What it does

- **Public patient booking** — open `?view=book`. No sign-in, no PIN.
  Pick service, doctor, date, a free slot, name / phone, then a confirmation screen.
- **Today's Queue dashboard** — date picker, stats, confirm / complete /
  cancel / no-show, mark reminder sent, delete.
- **Book Appointment** — real-time slot check, double-booking block,
  holidays block slots.
- **WhatsApp Booking Simulator** — a working chat model (name → phone →
  problem → doctor → date → slot). No real WhatsApp is sent here.
- **Doctors** — add / delete, working hours and slot length.
- **Services** — add / delete, duration and fee in $ (USD).
- **Holidays** — whole clinic or one doctor; blocks slots and bookings.
- **Daily Report** — totals by doctor, service and source, plus fees and an
  owner summary.
- **Google Sheets** — paste an Apps Script Web App URL, Test Connection,
  Sync All, sync log, plus the full copy-paste `Code.gs` and a 5-step
  deploy guide. A Sheets failure never blocks a booking.
- **Booking Link** — the public link is built from the deployed site URL
  plus `?view=book`, with Copy, Share on WhatsApp and Open controls.
- **PIN login for admin** — first open sets a 4-digit PIN
  (“Set PIN and Claim This Clinic”). The admin panel stays locked until
  the correct PIN is entered. Lock button in the header, Change PIN in
  Settings. The PIN is stored only as a SHA-256 hash in localStorage.
  The public booking page stays open without a PIN.

## Demo data (built in)

- Clinic: **City Care Clinic**, Business Bay, Dubai, UAE
- Phone / WhatsApp: **+971 50 123 4567**
- Doctor: **Dr Ayesha**, General Physician, 10:00–14:00, 30-minute slots
- Services: General Consultation **$25 / 30 min**, Follow-up Visit
  **$15 / 20 min**, Skin Consultation **$30 / 30 min**
- Currency is **$ (USD)**. Do not change it to AED in the demo.

This is demo / sample data only. Replace it in Settings / Doctors /
Services for a real clinic.

## Data storage

Data is stored in the browser's **localStorage** in this Vercel version
(key `clinic-appointment-automation-v1`), per browser / device.
Google Sheets is the shared
record once the clinic connects its own Apps Script URL. No Apps Script
URL is hard-coded in this code; the field starts empty.

## Deploy to Vercel

### 1. Put this folder on GitHub

```bash
cd clinic-appointment-automation-deployable
git init
git add .
git commit -m "Clinic Appointment Automation v1"
git branch -M main
git remote add origin https://github.com/<your-username>/clinic-appointment-automation.git
git push -u origin main
```

### 2. Import into Vercel

1. Go to <https://vercel.com> → **Add New → Project** → **Import** the
   GitHub repo above.
2. Framework Preset: **Vite** (auto-detected).
3. Build Command: `npm run build`
4. Output Directory: `dist`
5. Environment Variables: **none required** for the demo.
6. Click **Deploy**.

### 3. Test the live site

- Home / admin: open the Vercel URL. On first open, set a 4-digit PIN.
- Public booking: open the Vercel URL with `?view=book`
  (for example `https://<your-app>.vercel.app/?view=book`).
  Book a test appointment — it should appear in Today's Queue.
- Google Sheets (optional): paste the clinic's Apps Script Web App URL
  in the Google Sheets tab, click **Test Connection**, then **Sync All**.

## Run locally

```bash
npm install
npm run dev
```

Then open <http://localhost:5173>. To test the production build:

```bash
npm run build
npm run preview
```

## Honest limits

- **localStorage per browser / device.** Two browsers do not share
  bookings unless Google Sheets is connected.
- **PIN is a gate, not secure authentication.** It stops casual access
  to the admin panel; it is not a full login system.
- **No real WhatsApp without each clinic's own setup.** Automatic
  WhatsApp confirmation / reminders need that clinic's own WhatsApp
  Cloud API app (from its own Facebook / Meta Business login, its own
  number verified by OTP) plus n8n / Make. Booking itself works
  without the API (Phase 1: booking link + Queue + Sheet).
- **No real Sheets test without a clinic Google account.** The Test
  Connection / Sync features were verified against the code path only;
  a live Sheet test needs the clinic's own Google account and a
  deployed Apps Script web app.
- **No payment is taken in this version.** Pricing shown in sales
  material ($499 one-time + $39/month, first 3 clinics $349) is a
  sales suggestion, not a checkout in the app.
