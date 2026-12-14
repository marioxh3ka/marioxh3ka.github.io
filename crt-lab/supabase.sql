-- CRT Lab: tabella dei profili utente su Supabase
-- Incolla tutto in Supabase > SQL Editor e premi Run.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text,
  level text,
  market text,
  settings jsonb,
  updated_at timestamptz default now()
);

alter table public.profiles enable row level security;

-- ogni utente vede e modifica solo il proprio profilo
create policy "profilo: leggi il tuo"      on public.profiles for select using (auth.uid() = id);
create policy "profilo: crea il tuo"       on public.profiles for insert with check (auth.uid() = id);
create policy "profilo: modifica il tuo"   on public.profiles for update using (auth.uid() = id);
