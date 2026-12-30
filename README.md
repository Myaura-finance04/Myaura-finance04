# Aura Finance — Multi-User Web App (GitLab Pages + Supabase)

This is the migrated, multi-user version of **Aura Finance Dashboard v2**.
- **Frontend:** Static HTML/CSS/JS hosted on **GitLab Pages** via `.gitlab-ci.yml`.
- **Database & Auth:** **Supabase** (separate PostgreSQL database + per-user authentication with Row-Level Security so every user only sees their own data).

---

## Project Structure

```text
aura-finance/
├── index.html              # App shell, Auth screen, and modals
├── styles.css              # Navy & Ice glassmorphism theme (light + dark)
├── js/
│   ├── auth.js             # Email/Password + Google OAuth login, signup, reset
│   ├── api.js              # All PostgreSQL CRUD operations via Supabase JS v2
│   └── app.js              # Dashboard UI logic, CSV import/export, settings
├── supabase/
│   └── schema.sql          # Full PostgreSQL schema + RLS policies + triggers
├── config.example.js       # Template for local Supabase configuration
├── .gitlab-ci.yml          # GitLab CI/CD pipeline for GitLab Pages
├── .gitignore              # Keeps local js/config.js out of git
└── README.md               # This guide
```

---

## Step 1: Set Up Your Separate Database & Auth (Supabase)

1. Go to https://supabase.com and sign in (free tier is plenty).
2. Click **New Project**, choose a name (e.g. `aura-finance`), set a strong database password, pick a region close to you (e.g. **Mumbai / ap-south-1**), and click **Create new project**.
3. Wait ~1–2 minutes for the database to finish starting.
4. Open **SQL Editor** in the left sidebar → **New query**.
5. Copy the entire contents of [`supabase/schema.sql`](supabase/schema.sql), paste it in, and click **Run**.
   - This creates all tables (`profiles`, `expenses`, `holdings`, `monthly_budgets`, `monthly_budget_items`, `loans`, `loan_installments`, `payment_statuses`, `chit_schedules`) with **Row-Level Security (RLS)** enabled so each user automatically gets their own isolated data.
6. Open **Project Settings → API** and copy two values:
   - **Project URL** (`https://xxxxx.supabase.co`)
   - **anon / public key** (safe for frontend use because RLS protects every row — **never** use `service_role` in frontend code).

---

## Step 2: Configure & Test Locally

1. Copy `config.example.js` to `js/config.js` and paste your `SUPABASE_URL` and `SUPABASE_ANON_KEY`:
   ```js
   window.AURA_CONFIG = {
     SUPABASE_URL: 'https://YOUR_PROJECT_ID.supabase.co',
     SUPABASE_ANON_KEY: 'YOUR_SUPABASE_ANON_PUBLIC_KEY'
   };
   ```
   *(Note: `js/config.js` is in `.gitignore`, so it won't be committed to GitLab.)*
2. Start a local static server from inside the project folder, for example:
   - **Python:** `python -m http.server 8000`
   - **VS Code:** Open folder and click **Go Live** (Live Server extension)
3. Open `http://localhost:8000` in your browser.
4. Click **Create Account**, register with your email and password, and sign in.
   - *(Tip: While testing, Supabase requires email confirmation by default. You can check your inbox, OR temporarily disable "Confirm email" in Supabase → **Authentication → Providers → Email**.)*

---

## Step 3: Host on GitLab Pages

1. Go to https://gitlab.com and create a **New project → Create blank project** (e.g. `aura-finance`).
2. Open a terminal inside this project folder and push the code:
   ```bash
   git init
   git add .
   git commit -m "Initial multi-user Aura Finance app"
   git branch -M main
   git remote add origin https://gitlab.com/YOUR_USERNAME/aura-finance.git
   git push -u origin main
   ```
3. In your GitLab project, go to **Settings → CI/CD → Variables** and add two variables:
   - Key: `SUPABASE_URL` → Value: your Supabase Project URL
   - Key: `SUPABASE_ANON_KEY` → Value: your Supabase `anon` public key
   - *(Optional: uncheck "Protect variable" if your branch isn't protected, or keep `main` protected as default.)*
4. Go to **Build → Pipelines** and run/retry the pipeline (or push a commit).
5. Once the `pages` job succeeds, go to **Deploy → Pages** to find your live URL (e.g. `https://YOUR_USERNAME.gitlab.io/aura-finance/`).
6. **Important:** Copy your live GitLab Pages URL and add it in Supabase:
   - **Authentication → URL Configuration → Site URL** = your GitLab Pages URL
   - Add both `http://localhost:8000` and your GitLab Pages URL under **Redirect URLs**.

---

## Step 4: (Optional) Enable Google Sign-In

1. In Supabase Dashboard, go to **Authentication → Providers → Google** and toggle it **On**.
2. Create an OAuth Client ID in Google Cloud Console and add Supabase's callback URL (`https://YOUR_PROJECT_ID.supabase.co/auth/v1/callback`).
3. Paste the Google **Client ID** and **Client Secret** into Supabase and click **Save**.
4. The **Continue with Google** button on your login screen will now work automatically.

---

## Step 5: Migrate Existing Google Sheet Data

1. Export your old Google Sheet tabs (`Expenses`, `Holding Entries`) as **CSV** (`File → Download → Comma-separated values (.csv)`).
2. Ensure dates are formatted as `YYYY-MM-DD`.
3. Sign in to your new Aura Finance web app:
   - **Expenses tab → Import CSV** (columns: `Date`, `Category`/`Item`, `Amount`, `Note`)
   - **Holdings tab → Import CSV** (columns: `Type`, `Item`, `Date`, `Amount`, `Current Value`)
4. Recreate your loans under **Loans → + Add loan** and add installments.
5. Configure your monthly recurring Home EXP and warning thresholds under **Settings (⚙)**.

---

## What Changed From the Original Google Apps Script App

- Added full **per-user login, signup, logout, password reset, and optional Google Sign-In**.
- Replaced Google Sheets backend with a **separate PostgreSQL database (Supabase)** protected by **Row-Level Security (`user_id = auth.uid()`)**.
- Made **Loans**, **Monthly Budget Items**, and **Settings** fully editable inside the app (removed hardcoded `HDFC-17.2L` / `INDUSLUND-17L` sheets and fixed the `"Indusland"` typo).
- Added **Edit Holding** modal support.
- Added **CSV Import** for migrating existing data and **formula-injection protection** on CSV exports.
- Added **double-submit protection** (disabled buttons while saving) across all forms and modals.
- Added **`.gitlab-ci.yml`** for automated deployment to **GitLab Pages** with CI/CD variable injection.
