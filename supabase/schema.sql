-- =====================================================================
-- Aura Finance — Multi-User PostgreSQL Schema for Supabase
-- Run this entire script once in Supabase Dashboard -> SQL Editor
-- Every table is protected with Row-Level Security (RLS) so each user
-- can only read and modify their own rows (user_id = auth.uid()).
-- =====================================================================

create extension if not exists "pgcrypto";

-- 1. User Profiles & Per-User Settings
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text default '',
  home_exp_amount numeric(12,2) not null default 20000,
  home_exp_day int not null default 1 check (home_exp_day between 1 and 31),
  tight_threshold numeric(12,2) not null default 5000,
  alert_percent numeric(5,2) not null default 80 check (alert_percent between 1 and 100),
  loan_auto_paid boolean not null default true,
  reminder_days int not null default 7 check (reminder_days between 0 and 60),
  timezone text not null default 'Asia/Kolkata',
  currency_symbol text not null default '₹',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Automatically create a profile row when a new user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. Expenses
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null,
  category text not null check (char_length(category) between 1 and 80),
  amount numeric(12,2) not null check (amount > 0 and amount <= 1000000000),
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists idx_expenses_user_date on public.expenses (user_id, date desc);

-- 3. Holdings (CHIT & INVESTMENT)
create table if not exists public.holdings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null check (type in ('CHIT', 'INVESTMENT')),
  item text not null check (char_length(item) between 1 and 80),
  date date not null,
  amount numeric(12,2) not null check (amount > 0 and amount <= 1000000000),
  current_value numeric(12,2) not null check (current_value >= 0 and current_value <= 10000000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_holdings_user_date on public.holdings (user_id, date desc);

-- 4. Monthly Budgets (received income per month, e.g. 'NOV-26')
create table if not exists public.monthly_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  month_key text not null check (month_key ~ '^[A-Z]{3}-\d{2}$'),
  received_amount numeric(12,2) not null default 0 check (received_amount >= 0),
  updated_at timestamptz not null default now(),
  unique (user_id, month_key)
);

-- 5. Monthly Budget Planned Items
create table if not exists public.monthly_budget_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  month_key text not null check (month_key ~ '^[A-Z]{3}-\d{2}$'),
  item text not null check (char_length(item) between 1 and 80),
  amount numeric(12,2) not null check (amount >= 0),
  include boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists idx_budget_items_user_month on public.monthly_budget_items (user_id, month_key);

-- 6. Loans (user-defined instead of hardcoded HDFC/INDUS)
create table if not exists public.loans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  short_code text not null default 'L' check (char_length(short_code) between 1 and 4),
  emi_key text not null check (char_length(emi_key) between 1 and 80),
  created_at timestamptz not null default now()
);
create index if not exists idx_loans_user on public.loans (user_id);

-- 7. Loan Installments
create table if not exists public.loan_installments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  loan_id uuid not null references public.loans(id) on delete cascade,
  due_date date not null,
  amount numeric(12,2) not null check (amount > 0),
  principal numeric(12,2) not null default 0 check (principal >= 0),
  interest numeric(12,2) not null default 0 check (interest >= 0),
  created_at timestamptz not null default now()
);
create index if not exists idx_installments_loan_date on public.loan_installments (loan_id, due_date asc);

-- 8. Scheduled Payment Status Overrides (PAID / OPEN)
create table if not exists public.payment_statuses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null,
  item_key text not null check (char_length(item_key) between 1 and 100),
  item_label text not null check (char_length(item_label) between 1 and 100),
  status text not null check (status in ('PAID', 'OPEN')),
  updated_at timestamptz not null default now(),
  unique (user_id, date, item_key)
);

-- 9. CHIT Schedules (optional 1L / 2L schedule rows)
create table if not exists public.chit_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  plan text not null check (plan in ('1L', '2L')),
  month_label text not null,
  due_amount numeric(12,2) not null default 0,
  dividend numeric(12,2) not null default 0,
  status text not null default 'OPEN',
  created_at timestamptz not null default now()
);
create index if not exists idx_chit_user_plan on public.chit_schedules (user_id, plan);

-- =====================================================================
-- Row-Level Security (RLS) Policies
-- =====================================================================
alter table public.profiles enable row level security;
alter table public.expenses enable row level security;
alter table public.holdings enable row level security;
alter table public.monthly_budgets enable row level security;
alter table public.monthly_budget_items enable row level security;
alter table public.loans enable row level security;
alter table public.loan_installments enable row level security;
alter table public.payment_statuses enable row level security;
alter table public.chit_schedules enable row level security;

-- Profiles policies
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles for insert with check (auth.uid() = id);
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

-- Generic user_id = auth.uid() policies for all app tables
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'expenses',
    'holdings',
    'monthly_budgets',
    'monthly_budget_items',
    'loans',
    'loan_installments',
    'payment_statuses',
    'chit_schedules'
  ] loop
    execute format('drop policy if exists "%1$s_own_select" on public.%1$s', tbl);
    execute format('create policy "%1$s_own_select" on public.%1$s for select using (auth.uid() = user_id)', tbl);

    execute format('drop policy if exists "%1$s_own_insert" on public.%1$s', tbl);
    execute format('create policy "%1$s_own_insert" on public.%1$s for insert with check (auth.uid() = user_id)', tbl);

    execute format('drop policy if exists "%1$s_own_update" on public.%1$s', tbl);
    execute format('create policy "%1$s_own_update" on public.%1$s for update using (auth.uid() = user_id) with check (auth.uid() = user_id)', tbl);

    execute format('drop policy if exists "%1$s_own_delete" on public.%1$s', tbl);
    execute format('create policy "%1$s_own_delete" on public.%1$s for delete using (auth.uid() = user_id)', tbl);
  end loop;
end;
$$;

-- =====================================================================
-- Role Grants & PostgREST Schema Cache Reload
-- =====================================================================
grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on table
  public.profiles,
  public.expenses,
  public.holdings,
  public.monthly_budgets,
  public.monthly_budget_items,
  public.loans,
  public.loan_installments,
  public.payment_statuses,
  public.chit_schedules
to authenticated;

grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

notify pgrst, 'reload schema';
