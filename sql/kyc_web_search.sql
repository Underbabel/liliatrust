-- =====================================================================
-- LiliaTrust Pro – v13 : KYC Entreprise par recherche web (Edge Function "kyc-search")
-- À exécuter APRÈS sql/liliatrust_database.sql (staging puis production). Idempotent.
--
-- One row per "Lancer le KYC": what was typed, the verdict, the field-by-field comparison and the
-- sources consulted. Rows are written ONLY by the Edge Function (service role): users can neither
-- insert nor change a result. The browser may read every column except "sources" (website list,
-- kept for the audit trail and visible in the Supabase dashboard only).
-- =====================================================================
create table if not exists public.kyc_checks (
  id                uuid primary key default gen_random_uuid(),
  client_id         uuid references public.clients(id) on delete cascade,
  requested_by      uuid references auth.users(id) on delete set null,
  requested_by_name text,
  query             jsonb not null default '{}'::jsonb,
  name_norm         text,
  ice_norm          text,
  rc_input          text,
  status            text not null default 'done' check (status in ('done', 'error')),
  verdict           text check (verdict in ('exists', 'probable', 'not_found', 'identity_conflict')),
  score             integer check (score between 0 and 100),
  source_count      integer not null default 0,
  consulted         integer not null default 0,
  conflict_count    integer not null default 0,
  fields            jsonb not null default '[]'::jsonb,
  sources           jsonb not null default '[]'::jsonb,
  pages_scraped     integer not null default 0,
  duration_ms       integer,
  model             text,
  error             text,
  created_at        timestamptz not null default now()
);
create index if not exists kyc_checks_ice_idx    on public.kyc_checks (ice_norm, created_at desc);
create index if not exists kyc_checks_user_idx   on public.kyc_checks (requested_by, created_at desc);
create index if not exists kyc_checks_client_idx on public.kyc_checks (client_id, created_at desc);

alter table public.kyc_checks enable row level security;
revoke all on public.kyc_checks from anon, authenticated;
grant select (id, client_id, requested_by, requested_by_name, query, status, verdict, score, source_count, consulted,
              conflict_count, fields, error, created_at) on public.kyc_checks to authenticated;
drop policy if exists kyc_checks_select on public.kyc_checks;
create policy kyc_checks_select on public.kyc_checks for select to authenticated
  using (public.is_staff() or (requested_by = auth.uid() and public.is_active_user()));

-- Loi 09-08: anonymising a client also removes its KYC results (erasure is handled by "on delete cascade")
create or replace function public.kyc_checks_on_client_anonymized() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.anonymized_at is not null and old.anonymized_at is null then
    delete from public.kyc_checks where client_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists trg_kyc_client_anonymized on public.clients;
create trigger trg_kyc_client_anonymized after update of anonymized_at on public.clients
  for each row execute function public.kyc_checks_on_client_anonymized();

-- Same hardening as section 12 of the main script: the trigger function is never called directly
alter function public.kyc_checks_on_client_anonymized() set search_path = public;
revoke execute on function public.kyc_checks_on_client_anonymized() from public, anon, authenticated;
