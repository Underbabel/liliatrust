-- =====================================================================
-- LiliaTrust: complete database setup, v5 (safe to re-run, keeps your data)
-- Supabase > SQL Editor > paste everything > Run
--
-- v3: firms, ticket assignment, notifications (+ realtime), payments, attachments, admin access to all profiles.
-- v5: Juridique / Recouvrement sections and firms are hidden from PARTNER (RLS); a PARTNER can still open a ticket.
-- v4: AGENT can change workflow / ticket status once the ticket is assigned to a firm,
--     partner notifications for attachments, billing (rates, verification usage, monthly statements).
-- =====================================================================

-- ============ 0. PROFILES (columns + read policies) ============
alter table public.profiles
  add column if not exists phone   text,
  add column if not exists adresse text;

alter table public.profiles enable row level security;

drop policy if exists "read own profile"        on public.profiles;
drop policy if exists "read active profiles"    on public.profiles;
drop policy if exists "admin reads all profiles" on public.profiles;
create policy "read own profile"
  on public.profiles for select to authenticated using (id = auth.uid());
create policy "read active profiles"
  on public.profiles for select to authenticated using (active = true);
-- ADMIN also sees disabled users (needed to reactivate them)
create policy "admin reads all profiles"
  on public.profiles for select to authenticated using (public.is_admin());

-- v4: subscription start (billing starts at that moment). Existing users: their creation date if known, else today.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'profiles' and column_name = 'subscription_start') then
    alter table public.profiles add column subscription_start timestamptz;
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'profiles' and column_name = 'created_at') then
      execute 'update public.profiles set subscription_start = created_at';
    end if;
    update public.profiles set subscription_start = now() where subscription_start is null;
    alter table public.profiles alter column subscription_start set default now();
    alter table public.profiles alter column subscription_start set not null;
  end if;
end $$;

-- ============ 1. HELPERS ============
create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active = true);
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and active = true and upper(role) = 'ADMIN');
$$;

-- v6: an AGENT who took charge of a ticket (assigned it to a firm: first come, first served) keeps
-- control of its status and of the workflow of the incidents of that client
create or replace function public.agent_can_handle_client(p_client uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1
                 from public.profiles p
                 join public.cases c on c.assigned_by = p.id
                 where p.id = auth.uid() and p.active = true and upper(p.role) = 'AGENT'
                   and c.client_id = p_client and c.firm_id is not null);
end $$;

-- v5: Juridique / Recouvrement (tickets and firms) are for ADMIN and AGENT only
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and active = true and upper(role) in ('ADMIN', 'AGENT'));
$$;

-- v5: a PARTNER may open a Juridique / Recouvrement ticket only on a client where he declared an incident
create or replace function public.partner_has_incident_on(p_client uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from public.incidents i
                 join public.profiles p on p.id = auth.uid() and p.active = true and upper(p.role) = 'PARTNER'
                 where i.client_id = p_client and i.declarant_id = auth.uid());
end $$;

-- v4: billing is visible to ADMIN and PARTNER only (never AGENT)
create or replace function public.can_see_billing() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and active = true and upper(role) in ('ADMIN', 'PARTNER'));
$$;

grant execute on function public.is_active_user(), public.is_admin(),
  public.agent_can_handle_client(uuid), public.can_see_billing(), public.is_staff(),
  public.partner_has_incident_on(uuid) to authenticated;

-- ============ 2. TABLES ============
create sequence if not exists public.incident_seq;
create sequence if not exists public.case_jur_seq;
create sequence if not exists public.case_rec_seq;

create table if not exists public.clients (
  id         uuid primary key default gen_random_uuid(),
  nom        text not null,
  type_ent   text not null default 'entreprise' check (type_ent in ('entreprise','individu')),
  rc_cne     text not null,
  ice        text,
  if_fiscal  text,
  phone1     text,
  phone2     text,
  email      text,
  adresse    text,
  rib        text,
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index if not exists clients_nom_unique on public.clients (lower(nom));

create table if not exists public.incidents (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique,
  client_id       uuid not null references public.clients(id) on delete restrict,
  cat             text not null,
  type            text not null,
  m_tot           numeric(14,2) not null default 0 check (m_tot  >= 0),
  m_paye          numeric(14,2) not null default 0 check (m_paye >= 0),
  m_rest          numeric(14,2) generated always as (greatest(m_tot - m_paye, 0)) stored,
  retard          integer not null default 0,
  ref_piece       text,
  description     text,
  incident_date   date,
  echeance        date,
  workflow        text not null default 'Soumis'
                  check (workflow in ('Soumis','En vérification','Confirmé','Régularisé','Rejeté')),
  declarant_id    uuid references auth.users(id),
  declarant_name  text,
  declarant_email text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (m_paye <= m_tot)
);
create index if not exists incidents_client_idx    on public.incidents (client_id);
alter table public.incidents add column if not exists origin text not null default 'declaration';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'incidents_origin_chk') then
    alter table public.incidents add constraint incidents_origin_chk check (origin in ('declaration','verification'));
  end if;
end $$;
create index if not exists incidents_declarant_idx on public.incidents (declarant_id);

create table if not exists public.incident_history (
  id          uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  from_wf     text,
  to_wf       text not null,
  user_id     uuid,
  user_name   text,
  changed_at  timestamptz not null default now()
);
create index if not exists incident_history_idx on public.incident_history (incident_id);

-- Payments recorded on an incident (written only by record_payment(), ADMIN only)
create table if not exists public.incident_payments (
  id          uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  amount      numeric(14,2) not null check (amount > 0),
  note        text,
  user_id     uuid,
  user_name   text,
  created_at  timestamptz not null default now()
);
create index if not exists incident_payments_idx on public.incident_payments (incident_id);

-- Attachments metadata (files live in the private storage bucket "incident-files")
create table if not exists public.incident_files (
  id               uuid primary key default gen_random_uuid(),
  incident_id      uuid not null references public.incidents(id) on delete cascade,
  path             text not null unique,
  name             text not null,
  size             bigint,
  mime             text,
  uploaded_by      uuid default auth.uid(),
  uploaded_by_name text,
  created_at       timestamptz not null default now()
);
create index if not exists incident_files_idx on public.incident_files (incident_id);

-- Law firms (Juridique) and recovery companies (Recouvrement)
create table if not exists public.firms (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null check (kind in ('Juridique','Recouvrement')),
  name            text not null check (length(btrim(name)) > 0),
  phone1          text,
  phone2          text,
  email           text,
  adresse         text,
  active          boolean not null default true,
  created_by      uuid default auth.uid() references auth.users(id),
  created_by_name text,
  created_at      timestamptz not null default now()
);
create unique index if not exists firms_kind_name_unique on public.firms (kind, lower(name));

-- Juridique / Recouvrement tickets: one ticket per client and per kind
create table if not exists public.cases (
  id             uuid primary key default gen_random_uuid(),
  n              text not null unique,
  kind           text not null check (kind in ('Juridique','Recouvrement')),
  client_id      uuid not null references public.clients(id) on delete restrict,
  montant        numeric(14,2) not null default 0,
  status         text not null default 'Nouveau',
  initiator_id   uuid references auth.users(id),
  initiator_name text,
  initiator_role text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (client_id, kind),
  check (
    (kind = 'Juridique' and status in ('Nouveau','En analyse','Documents demandés','En cours','Résolu','Clôturé'))
    or
    (kind = 'Recouvrement' and status in ('Nouveau','Relance amiable','Négociation','Promesse de paiement','Paiement partiel','Payé','Escalade juridique','Échec / clôturé'))
  )
);
create index if not exists cases_client_idx on public.cases (client_id);

-- v3: assignment of a ticket to a firm
alter table public.cases add column if not exists firm_id          uuid references public.firms(id) on delete set null;
alter table public.cases add column if not exists assigned_at      timestamptz;
alter table public.cases add column if not exists assigned_by      uuid;
alter table public.cases add column if not exists assigned_by_name text;
alter table public.cases add column if not exists assigned_by_role text;   -- v8: lets the screens highlight the tickets taken by an AGENT
create index if not exists cases_firm_idx on public.cases (firm_id);

-- Audit journal (append-only)
create table if not exists public.audit_log (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id    uuid,
  user_name  text,
  user_role  text,
  action     text not null check (length(action) between 1 and 500)
);
create index if not exists audit_log_created_idx on public.audit_log (created_at desc);

-- Notifications (one row per recipient; rows are created by triggers only)
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null,
  title       text not null,
  message     text not null,
  incident_id uuid references public.incidents(id) on delete cascade,
  case_kind   text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

-- ============ 3. FUNCTIONS & TRIGGERS ============

-- 3.1 Audit: the journal row is always stamped with the real logged-in user
create or replace function public.audit_log_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  if auth.uid() is not null then
    select name, email, role into p from public.profiles where id = auth.uid() and active = true;
    if not found then raise exception 'Utilisateur non autorisé'; end if;
    new.user_id   := auth.uid();
    new.user_name := coalesce(p.name, p.email);
    new.user_role := upper(p.role);
  end if;
  new.created_at := now();
  return new;
end $$;

drop trigger if exists trg_audit_bi on public.audit_log;
create trigger trg_audit_bi before insert on public.audit_log
  for each row execute function public.audit_log_before_insert();

-- Internal helper used by the triggers below (users cannot call it directly)
create or replace function public.write_audit(p_action text) returns void
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  select name, email, role into p from public.profiles where id = auth.uid();
  insert into public.audit_log (user_id, user_name, user_role, action)
  values (auth.uid(), coalesce(p.name, p.email, 'Système'), upper(p.role), left(p_action, 500));
end $$;

revoke all on function public.write_audit(text) from public, anon, authenticated;

-- 3.2 Notifications helpers (internal)
-- Everybody active, except the person who did the action
create or replace function public.notify_all_active(
  p_actor uuid, p_kind text, p_title text, p_message text, p_incident uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, kind, title, message, incident_id)
  select p.id, p_kind, p_title, left(p_message, 500), p_incident
  from public.profiles p
  where p.active = true and (p_actor is null or p.id <> p_actor);
end $$;

-- v8: when an AGENT acts (workflow, ticket status, taking a ticket), every active ADMIN is told
create or replace function public.notify_admins_if_agent(
  p_kind text, p_title text, p_message text, p_incident uuid, p_case_kind text)
returns void language plpgsql security definer set search_path = public as $$
declare an text;
begin
  select coalesce(name, email) into an from public.profiles where id = auth.uid() and upper(role) = 'AGENT';
  if an is null then return; end if;
  insert into public.notifications (user_id, kind, title, message, incident_id, case_kind)
  select p.id, p_kind, p_title, left(p_message || ' · par ' || an || ' (agent)', 500), p_incident, p_case_kind
  from public.profiles p where p.active = true and upper(p.role) = 'ADMIN';
end $$;
revoke all on function public.notify_admins_if_agent(text, text, text, uuid, text) from public, anon, authenticated;

-- v8: read notifications disappear after 7 days, any notification after 60 days
create or replace function public.purge_old_notifications() returns void
language sql security definer set search_path = public as $$
  delete from public.notifications
   where (read_at is not null and read_at < now() - interval '7 days')
      or created_at < now() - interval '60 days';
$$;
revoke all on function public.purge_old_notifications() from public, anon;
grant execute on function public.purge_old_notifications() to authenticated;
-- the user can also clear his own read notifications right away
create or replace function public.clear_my_read_notifications() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from public.notifications where user_id = auth.uid() and read_at is not null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.clear_my_read_notifications() from public, anon;
grant execute on function public.clear_my_read_notifications() to authenticated;

-- PARTNER users who declared at least one incident on the same client ("related incidents")
create or replace function public.notify_related_partners(
  p_client uuid, p_actor uuid, p_kind text, p_title text, p_message text, p_incident uuid, p_case_kind text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, kind, title, message, incident_id, case_kind)
  select distinct p.id, p_kind, p_title, left(p_message, 500), p_incident, p_case_kind
  from public.incidents i
  join public.profiles p on p.id = i.declarant_id
  where i.client_id = p_client
    and p.active = true
    and upper(p.role) = 'PARTNER'
    and (p_actor is null or p.id <> p_actor);
end $$;

revoke all on function public.notify_all_active(uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.notify_related_partners(uuid, uuid, text, text, text, uuid, text) from public, anon, authenticated;

-- 3.3 Incidents: reference number, declarant stamp, non-admins can only start at Soumis / En vérification
create or replace function public.incidents_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  if new.ref is null then
    new.ref := 'INC-' || extract(year from now())::int || '-' || lpad(nextval('public.incident_seq')::text, 4, '0');
  end if;
  if auth.uid() is null then return new; end if;   -- SQL editor / service role
  select name, email, role into p from public.profiles where id = auth.uid() and active = true;
  if not found then raise exception 'Utilisateur non autorisé'; end if;
  new.declarant_id    := auth.uid();
  new.declarant_name  := coalesce(p.name, p.email);
  new.declarant_email := p.email;
  if upper(p.role) <> 'ADMIN' and new.workflow not in ('Soumis','En vérification') then
    raise exception 'Seul un administrateur peut créer un incident avec le workflow %', new.workflow;
  end if;
  return new;
end $$;

-- Incidents: only the workflow may change (and the paid amount, but only inside record_payment)
create or replace function public.incidents_before_update() returns trigger
language plpgsql as $$
declare ignore_keys text[] := array['workflow','updated_at','m_rest'];
begin
  if coalesce(current_setting('app.allow_payment', true), '') = '1' then
    ignore_keys := array_append(ignore_keys, 'm_paye');
  end if;
  -- v9: anonymising a client also wipes the free-text fields of its incidents
  if coalesce(current_setting('app.anonymize', true), '') = '1' then
    ignore_keys := ignore_keys || array['description','ref_piece'];
  end if;
  if (to_jsonb(new) - ignore_keys) is distinct from (to_jsonb(old) - ignore_keys) then
    raise exception 'Seul le workflow peut être modifié.';
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Incidents: workflow history + audit journal + notifications, written by the database
create or replace function public.incidents_log_history() returns trigger
language plpgsql security definer set search_path = public as $$
declare uname text; cname text;
begin
  select coalesce(name, email) into uname from public.profiles where id = auth.uid();
  select nom into cname from public.clients where id = new.client_id;
  if tg_op = 'INSERT' then
    insert into public.incident_history (incident_id, from_wf, to_wf, user_id, user_name)
    values (new.id, null, new.workflow, auth.uid(), coalesce(uname, new.declarant_name, 'Système'));
    perform public.write_audit('Déclaration incident ' || new.ref || ' (' || new.type || ') - '
                               || coalesce(cname, 'client') || ' - workflow ' || new.workflow);
    perform public.notify_all_active(auth.uid(), 'incident_new', 'Nouvel incident déclaré',
      new.ref || ' · ' || new.type || ' · ' || coalesce(cname, 'client') || ' · '
      || round(new.m_rest)::text || ' MAD restants · par ' || coalesce(new.declarant_name, 'Système'),
      new.id);
  elsif new.workflow is distinct from old.workflow then
    insert into public.incident_history (incident_id, from_wf, to_wf, user_id, user_name)
    values (new.id, old.workflow, new.workflow, auth.uid(), coalesce(uname, 'Système'));
    perform public.write_audit('Workflow ' || new.ref || ' : ' || old.workflow || ' → ' || new.workflow);
    perform public.notify_related_partners(new.client_id, auth.uid(), 'workflow', 'Workflow modifié',
      new.ref || ' · ' || coalesce(cname, 'client') || ' : ' || old.workflow || ' → ' || new.workflow,
      new.id, null);
    perform public.notify_admins_if_agent('workflow', 'Workflow modifié par un agent',
      new.ref || ' · ' || coalesce(cname, 'client') || ' : ' || old.workflow || ' → ' || new.workflow, new.id, null);
  end if;
  return null;
end $$;

drop trigger if exists trg_incidents_bi on public.incidents;
create trigger trg_incidents_bi before insert on public.incidents
  for each row execute function public.incidents_before_insert();

drop trigger if exists trg_incidents_bu on public.incidents;
create trigger trg_incidents_bu before update on public.incidents
  for each row execute function public.incidents_before_update();

drop trigger if exists trg_incidents_hist on public.incidents;
create trigger trg_incidents_hist after insert or update on public.incidents
  for each row execute function public.incidents_log_history();

-- 3.4 Record a payment on an incident (ADMIN only). Adds to the paid amount, logs, notifies.
create or replace function public.record_payment(
  p_incident uuid, p_amount numeric, p_note text default null, p_mark_regularise boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare inc record; uname text; cname text; new_paye numeric; solde numeric;
begin
  if not public.is_admin() then
    raise exception 'Seul un administrateur peut enregistrer un paiement.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Le montant du paiement doit être supérieur à zéro.';
  end if;
  select * into inc from public.incidents where id = p_incident for update;
  if not found then raise exception 'Incident introuvable.'; end if;
  if p_amount > inc.m_rest then
    raise exception 'Le paiement (% MAD) dépasse le montant restant (% MAD).', p_amount, inc.m_rest;
  end if;

  select coalesce(name, email) into uname from public.profiles where id = auth.uid();
  select nom into cname from public.clients where id = inc.client_id;

  insert into public.incident_payments (incident_id, amount, note, user_id, user_name)
  values (p_incident, p_amount, nullif(btrim(p_note), ''), auth.uid(), uname);

  new_paye := inc.m_paye + p_amount;
  solde    := greatest(inc.m_tot - new_paye, 0);
  perform set_config('app.allow_payment', '1', true);
  update public.incidents set m_paye = new_paye where id = p_incident;
  perform set_config('app.allow_payment', '0', true);

  perform public.write_audit('Paiement de ' || p_amount::text || ' MAD sur ' || inc.ref
                             || ' (solde ' || solde::text || ' MAD)');
  perform public.notify_related_partners(inc.client_id, auth.uid(), 'payment', 'Paiement enregistré',
    inc.ref || ' · ' || coalesce(cname, 'client') || ' : ' || p_amount::text
    || ' MAD reçus, solde ' || solde::text || ' MAD', inc.id, null);

  -- fully paid: move to Régularisé (the workflow trigger logs it and notifies)
  if p_mark_regularise and solde = 0 and inc.workflow <> 'Régularisé' then
    update public.incidents set workflow = 'Régularisé' where id = p_incident;
  end if;
end $$;

revoke all on function public.record_payment(uuid, numeric, text, boolean) from public, anon;
grant execute on function public.record_payment(uuid, numeric, text, boolean) to authenticated;

-- 3.5 Tickets: number, amount, status and initiator are set by the database
create or replace function public.cases_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  if new.kind = 'Juridique' then
    new.n := 'JUR-' || extract(year from now())::int || '-' || lpad(nextval('public.case_jur_seq')::text, 4, '0');
  else
    new.n := 'REC-' || extract(year from now())::int || '-' || lpad(nextval('public.case_rec_seq')::text, 4, '0');
  end if;
  new.status  := 'Nouveau';
  new.montant := (select coalesce(sum(m_rest), 0) from public.incidents where client_id = new.client_id);
  new.firm_id := null; new.assigned_at := null; new.assigned_by := null; new.assigned_by_name := null;
  if auth.uid() is not null then
    select name, email, role into p from public.profiles where id = auth.uid() and active = true;
    if not found then raise exception 'Utilisateur non autorisé'; end if;
    new.initiator_id   := auth.uid();
    new.initiator_name := coalesce(p.name, p.email);
    new.initiator_role := upper(p.role);
  end if;
  return new;
end $$;

-- Tickets: only the status and the assigned firm may change
create or replace function public.cases_before_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare f record; p record;
        ignore_keys text[] := array['status','updated_at','firm_id','assigned_at','assigned_by','assigned_by_name','assigned_by_role','sla_alerted_at'];
begin
  if (to_jsonb(new) - ignore_keys) is distinct from (to_jsonb(old) - ignore_keys) then
    raise exception 'Seul le statut ou la société assignée peut être modifié.';
  end if;
  -- v4: the handler (non-admin) can change the status only once the ticket is assigned to a firm
  if new.status is distinct from old.status and auth.uid() is not null
     and old.firm_id is null and not public.is_admin() then
    raise exception 'Assignez d''abord ce dossier à une société avant de modifier son statut.';
  end if;
  if new.firm_id is distinct from old.firm_id then
    if new.firm_id is null then
      new.assigned_at := null; new.assigned_by := null; new.assigned_by_name := null; new.assigned_by_role := null;
    else
      select kind, active into f from public.firms where id = new.firm_id;
      if not found or f.active is not true then
        raise exception 'Société introuvable ou désactivée.';
      end if;
      if f.kind <> new.kind then
        raise exception 'Ce type de société ne correspond pas au dossier (%).', new.kind;
      end if;
      select name, email, role into p from public.profiles where id = auth.uid();
      new.assigned_at      := now();
      new.assigned_by_role := upper(p.role);
      new.assigned_by      := auth.uid();
      new.assigned_by_name := coalesce(p.name, p.email);
    end if;
  else
    -- firm unchanged: assignment details cannot be tampered with
    new.assigned_at := old.assigned_at;
    if coalesce(current_setting('app.reassign', true), '') = '1' then
      null;   -- v9: an ADMIN reassigning the ticket of an absent agent (reassign_case) sets the new owner
    else
      new.assigned_by := old.assigned_by; new.assigned_by_name := old.assigned_by_name;
      -- (the SQL editor, auth.uid() null, may fill the role of rows assigned before v8)
      if auth.uid() is not null then new.assigned_by_role := old.assigned_by_role; end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Tickets: audit journal + notifications to related partners
create or replace function public.cases_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare cname text; fname text;
begin
  select nom into cname from public.clients where id = new.client_id;
  if tg_op = 'INSERT' then
    perform public.write_audit('Création ticket ' || new.n || ' (' || new.kind || ') - ' || coalesce(cname, 'client'));
    perform public.notify_related_partners(new.client_id, auth.uid(), 'ticket_new', 'Nouveau dossier ' || new.kind,
      new.n || ' ouvert pour ' || coalesce(cname, 'client'), null, new.kind);
    -- a ticket opened by a PARTNER is handled by the team: tell all ADMIN / AGENT
    if new.initiator_role = 'PARTNER' then
      insert into public.notifications (user_id, kind, title, message, case_kind)
      select p.id, 'ticket_new', 'Dossier ' || new.kind || ' ouvert par un partenaire',
             new.n || ' · ' || coalesce(cname, 'client') || ' · ' || coalesce(new.initiator_name, 'partenaire'), new.kind
      from public.profiles p where p.active = true and upper(p.role) in ('ADMIN', 'AGENT');
    end if;
  else
    if new.status is distinct from old.status then
      perform public.write_audit('Statut ' || new.n || ' : ' || old.status || ' → ' || new.status);
      perform public.notify_related_partners(new.client_id, auth.uid(), 'ticket_status', 'Dossier ' || new.kind || ' mis à jour',
        new.n || ' · ' || coalesce(cname, 'client') || ' : ' || old.status || ' → ' || new.status, null, new.kind);
      perform public.notify_admins_if_agent('ticket_status', 'Statut de dossier modifié par un agent',
        new.n || ' · ' || coalesce(cname, 'client') || ' : ' || old.status || ' → ' || new.status, null, new.kind);
    end if;
    if new.firm_id is distinct from old.firm_id then
      select name into fname from public.firms where id = new.firm_id;
      perform public.write_audit(case when new.firm_id is null
        then 'Dossier ' || new.n || ' : assignation retirée'
        else 'Dossier ' || new.n || ' assigné à ' || coalesce(fname, 'société') end);
      perform public.notify_related_partners(new.client_id, auth.uid(), 'ticket_firm', 'Dossier ' || new.kind || ' : assignation',
        case when new.firm_id is null
          then new.n || ' · ' || coalesce(cname, 'client') || ' : assignation retirée'
          else new.n || ' · ' || coalesce(cname, 'client') || ' assigné à ' || coalesce(fname, 'société') end,
        null, new.kind);
      perform public.notify_admins_if_agent('ticket_firm',
        case when new.firm_id is null then 'Dossier libéré par un agent' else 'Dossier pris en charge par un agent' end,
        case when new.firm_id is null
          then new.n || ' · ' || coalesce(cname, 'client') || ' : assignation retirée'
          else new.n || ' · ' || coalesce(cname, 'client') || ' assigné à ' || coalesce(fname, 'société') end,
        null, new.kind);
    end if;
  end if;
  return null;
end $$;

drop trigger if exists trg_cases_bi on public.cases;
create trigger trg_cases_bi before insert on public.cases
  for each row execute function public.cases_before_insert();

drop trigger if exists trg_cases_bu on public.cases;
create trigger trg_cases_bu before update on public.cases
  for each row execute function public.cases_before_update();

-- v8 backfill (after the trigger function above is the new one): role of whoever assigned each ticket
update public.cases c set assigned_by_role = upper(p.role) from public.profiles p where p.id = c.assigned_by and c.assigned_by_role is null;

drop trigger if exists trg_cases_audit on public.cases;
create trigger trg_cases_audit after insert or update on public.cases
  for each row execute function public.cases_audit();

-- 3.6 Firms: stamp creator, kind is immutable, audit
create or replace function public.firms_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  new.name   := btrim(new.name);
  new.active := true;
  if auth.uid() is not null then
    select name, email into p from public.profiles where id = auth.uid() and active = true;
    if not found then raise exception 'Utilisateur non autorisé'; end if;
    new.created_by      := auth.uid();
    new.created_by_name := coalesce(p.name, p.email);
  end if;
  return new;
end $$;

create or replace function public.firms_before_update() returns trigger
language plpgsql as $$
begin
  if new.kind is distinct from old.kind
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Le type de société ne peut pas être modifié.';
  end if;
  new.name := btrim(new.name);
  return new;
end $$;

create or replace function public.firms_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('Ajout ' || case when new.kind = 'Juridique' then 'cabinet juridique ' else 'société de recouvrement ' end || new.name);
  elsif new.active is distinct from old.active then
    perform public.write_audit(case when new.active then 'Réactivation de ' else 'Désactivation de ' end || new.name || ' (' || new.kind || ')');
  else
    perform public.write_audit('Modification de ' || new.name || ' (' || new.kind || ')');
  end if;
  return null;
end $$;

drop trigger if exists trg_firms_bi on public.firms;
create trigger trg_firms_bi before insert on public.firms
  for each row execute function public.firms_before_insert();
drop trigger if exists trg_firms_bu on public.firms;
create trigger trg_firms_bu before update on public.firms
  for each row execute function public.firms_before_update();
drop trigger if exists trg_firms_audit on public.firms;
create trigger trg_firms_audit after insert or update on public.firms
  for each row execute function public.firms_audit();

-- 3.7 Attachments: stamp the uploader, max 10 files per incident, audit
create or replace function public.incident_files_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  if auth.uid() is not null then
    select name, email into p from public.profiles where id = auth.uid() and active = true;
    if not found then raise exception 'Utilisateur non autorisé'; end if;
    new.uploaded_by      := auth.uid();
    new.uploaded_by_name := coalesce(p.name, p.email);
  end if;
  if (select count(*) from public.incident_files where incident_id = new.incident_id) >= 10 then
    raise exception 'Maximum 10 pièces jointes par incident.';
  end if;
  return new;
end $$;

create or replace function public.incident_files_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  select ref into r from public.incidents where id = new.incident_id;
  perform public.write_audit('Pièce jointe ajoutée à ' || coalesce(r, 'incident') || ' : ' || new.name);
  perform public.notify_related_partners(
    (select client_id from public.incidents where id = new.incident_id), auth.uid(), 'file',
    'Pièce jointe ajoutée', coalesce(r, 'incident') || ' · ' || new.name, new.incident_id, null);
  -- v7: a justification added by a PARTNER also tells the team (ADMIN / AGENT)
  if exists (select 1 from public.profiles where id = auth.uid() and upper(role) = 'PARTNER') then
    insert into public.notifications (user_id, kind, title, message, incident_id)
    select p.id, 'file', 'Pièce justificative ajoutée par un partenaire',
           coalesce(r, 'incident') || ' · ' || new.name || ' · ' || coalesce(new.uploaded_by_name, 'partenaire'), new.incident_id
    from public.profiles p where p.active = true and upper(p.role) in ('ADMIN', 'AGENT') and p.id <> auth.uid();
  end if;
  return null;
end $$;

drop trigger if exists trg_incident_files_bi on public.incident_files;
create trigger trg_incident_files_bi before insert on public.incident_files
  for each row execute function public.incident_files_before_insert();
drop trigger if exists trg_incident_files_audit on public.incident_files;
create trigger trg_incident_files_audit after insert on public.incident_files
  for each row execute function public.incident_files_audit();

-- ============ 4. ROW LEVEL SECURITY ============
alter table public.clients           enable row level security;
alter table public.incidents         enable row level security;
alter table public.incident_history  enable row level security;
alter table public.incident_payments enable row level security;
alter table public.incident_files    enable row level security;
alter table public.firms             enable row level security;
alter table public.cases             enable row level security;
alter table public.audit_log         enable row level security;
alter table public.notifications     enable row level security;

revoke all on public.clients, public.incidents, public.incident_history, public.incident_payments,
              public.incident_files, public.firms, public.cases, public.audit_log, public.notifications from anon;

revoke all on public.notifications from authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

grant select, insert, update on public.clients, public.incidents, public.cases, public.firms to authenticated;
grant select on public.incident_history, public.incident_payments to authenticated;
grant select, insert on public.incident_files, public.audit_log to authenticated;

-- clients
drop policy if exists clients_select on public.clients;
drop policy if exists clients_insert on public.clients;
drop policy if exists clients_update on public.clients;
create policy clients_select on public.clients for select to authenticated using (public.is_active_user());
create policy clients_insert on public.clients for insert to authenticated with check (public.is_active_user());
create policy clients_update on public.clients for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- incidents (everyone reads and declares; ADMIN, or the AGENT handling an assigned ticket of the client, changes the workflow)
drop policy if exists incidents_select on public.incidents;
drop policy if exists incidents_insert on public.incidents;
drop policy if exists incidents_update on public.incidents;
create policy incidents_select on public.incidents for select to authenticated using (public.is_active_user());
create policy incidents_insert on public.incidents for insert to authenticated with check (public.is_active_user());
create policy incidents_update on public.incidents for update to authenticated
  using (public.is_admin() or public.agent_can_handle_client(client_id))
  with check (public.is_admin() or public.agent_can_handle_client(client_id));

-- incident history and payments (read only; written by triggers / record_payment)
drop policy if exists history_select on public.incident_history;
create policy history_select on public.incident_history for select to authenticated using (public.is_active_user());
drop policy if exists payments_select on public.incident_payments;
create policy payments_select on public.incident_payments for select to authenticated using (public.is_active_user());

-- attachments (everyone reads; the declarant or an ADMIN adds)
drop policy if exists files_select on public.incident_files;
drop policy if exists files_insert on public.incident_files;
create policy files_select on public.incident_files for select to authenticated using (public.is_active_user());
create policy files_insert on public.incident_files for insert to authenticated
  with check (public.is_active_user() and (
    public.is_admin()
    or exists (select 1 from public.incidents i where i.id = incident_id and i.declarant_id = auth.uid())));

-- firms (ADMIN and AGENT read and add; only ADMIN edits or deactivates; PARTNER sees nothing)
drop policy if exists firms_select on public.firms;
drop policy if exists firms_insert on public.firms;
drop policy if exists firms_update on public.firms;
create policy firms_select on public.firms for select to authenticated using (public.is_staff());
create policy firms_insert on public.firms for insert to authenticated with check (public.is_staff() and active = true);
create policy firms_update on public.firms for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- tickets (ADMIN / AGENT open one on any client, a PARTNER only on a client where he declared an incident; ADMIN and AGENT read all of them, a PARTNER only the ones he opened;
-- ADMIN or an AGENT handler changes status / assigned firm)
drop policy if exists cases_select on public.cases;
drop policy if exists cases_insert on public.cases;
drop policy if exists cases_update on public.cases;
create policy cases_select on public.cases for select to authenticated
  using (public.is_staff() or initiator_id = auth.uid());
create policy cases_insert on public.cases for insert to authenticated
  with check (public.is_active_user() and (public.is_admin() or public.partner_has_incident_on(client_id)));
create policy cases_update on public.cases for update to authenticated
  using (public.is_admin() or (public.is_staff() and (firm_id is null or assigned_by = auth.uid())))
  with check (public.is_admin() or (public.is_staff() and (firm_id is null or assigned_by = auth.uid())));

-- audit journal (ADMIN reads; any active user appends; nobody edits or deletes)
drop policy if exists audit_select on public.audit_log;
drop policy if exists audit_insert on public.audit_log;
create policy audit_select on public.audit_log for select to authenticated using (public.is_admin());
create policy audit_insert on public.audit_log for insert to authenticated with check (public.is_active_user());

-- notifications (each user reads and marks as read only their own)
drop policy if exists notif_select on public.notifications;
drop policy if exists notif_update on public.notifications;
create policy notif_select on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notif_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ============ 5. STORAGE (private bucket for attachments) ============
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('incident-files', 'incident-files', false, 10485760, array[
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "incident files read"   on storage.objects;
drop policy if exists "incident files upload" on storage.objects;
create policy "incident files read" on storage.objects for select to authenticated
  using (bucket_id = 'incident-files' and public.is_active_user());
-- upload only into the folder of an incident you declared (or any incident for an ADMIN); no update / delete policy
create policy "incident files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'incident-files' and public.is_active_user() and (
    public.is_admin()
    or exists (select 1 from public.incidents i
               where i.id::text = (storage.foldername(name))[1] and i.declarant_id = auth.uid())));

-- ============ 6. REALTIME (live notifications) ============
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

drop function if exists public.billing_compute(uuid, date);   -- v4 signature, replaced below

-- ============ 8. BILLING (v4, extended in v5 with early payment closing) ============
-- Rates are versioned (history kept); statements are frozen snapshots. A calendar month is covered by one
-- statement generated at month end, or by several when the ADMIN closes the payment early
-- (statement 1: month start -> closing moment, statement 2: closing moment -> month end).
-- ADMIN edits the rates; PARTNER sees only his own figures; AGENT sees nothing.

create sequence if not exists public.statement_seq;

create table if not exists public.billing_rates (
  id                bigint generated always as identity primary key,
  effective_from    timestamptz not null default now(),
  subscription_fee  numeric(12,2) not null check (subscription_fee >= 0),   -- MAD per month
  cheque_fee        numeric(12,2) not null check (cheque_fee >= 0),         -- MAD per cheque verification
  kyc_fee           numeric(12,2) not null check (kyc_fee >= 0),            -- MAD per KYC verification
  juridique_rate    numeric(6,3),   -- legacy (v1-v9, % of declared amount) - no longer used
  recouvrement_rate numeric(6,3),   -- legacy (v1-v9, % of declared amount) - no longer used
  changed_by        uuid,
  changed_by_name   text
);
-- v10: add-ons are FIXED amounts (MAD) per incident linked to an open juridique / recouvrement file
alter table public.billing_rates
  add column if not exists juridique_fee    numeric(12,2) not null default 300 check (juridique_fee >= 0),
  add column if not exists recouvrement_fee numeric(12,2) not null default 350 check (recouvrement_fee >= 0);
alter table public.billing_rates alter column juridique_rate drop not null;
alter table public.billing_rates alter column recouvrement_rate drop not null;
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.billing_rates'::regclass and contype = 'c'
              and (pg_get_constraintdef(oid) ilike '%juridique_rate%' or pg_get_constraintdef(oid) ilike '%recouvrement_rate%') loop
    execute format('alter table public.billing_rates drop constraint %I', c.conname);
  end loop;
end $$;
insert into public.billing_rates (effective_from, subscription_fee, cheque_fee, kyc_fee, juridique_fee, recouvrement_fee, changed_by_name)
select '2000-01-01'::timestamptz, 800, 20, 15, 300, 350, 'Tarifs initiaux'
where not exists (select 1 from public.billing_rates);

-- One row per verification run by a PARTNER (billed to him)
create table if not exists public.verification_usage (
  id         uuid primary key default gen_random_uuid(),
  partner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('CHEQUE', 'KYC')),
  reference  text,
  created_at timestamptz not null default now()
);
create index if not exists verification_usage_idx on public.verification_usage (partner_id, created_at);

-- Statements (immutable snapshot, only the paid status changes, through the admin functions)
create table if not exists public.billing_statements (
  id                  uuid primary key default gen_random_uuid(),
  number              text not null unique,
  partner_id          uuid not null references auth.users(id) on delete cascade,
  partner_name        text,
  partner_email       text,
  period              date not null,                       -- first day of the billed month
  subscription_amount numeric(14,2) not null default 0,
  cheque_count        integer not null default 0,
  cheque_amount       numeric(14,2) not null default 0,
  kyc_count           integer not null default 0,
  kyc_amount          numeric(14,2) not null default 0,
  addon_jur_amount    numeric(14,2) not null default 0,
  addon_rec_amount    numeric(14,2) not null default 0,
  total               numeric(14,2) not null default 0,
  detail              jsonb not null default '{}'::jsonb,
  status              text not null default 'Émis' check (status in ('Émis', 'Payé')),
  generated_at        timestamptz not null default now(),
  paid_at             timestamptz,
  paid_by_name        text
);
-- v5: a month may have several statements (early closing); upgrade from v4 keeps existing rows
alter table public.billing_statements
  add column if not exists period_from  timestamptz,
  add column if not exists period_to    timestamptz,
  add column if not exists closed_early boolean not null default false,
  add column if not exists final        boolean not null default false,   -- unpaid early closing: the rest of the month is not billed
  add column if not exists close_note   text;
alter table public.billing_statements drop constraint if exists billing_statements_partner_id_period_key;
update public.billing_statements
   set period_from = period::timestamp at time zone 'Africa/Casablanca',
       period_to   = (period + interval '1 month')::timestamp at time zone 'Africa/Casablanca'
 where period_from is null or period_to is null;
alter table public.billing_statements alter column period_from set not null;
alter table public.billing_statements alter column period_to   set not null;
create unique index if not exists billing_statements_window_unique on public.billing_statements (partner_id, period_from);

alter table public.billing_rates       enable row level security;
alter table public.verification_usage  enable row level security;
alter table public.billing_statements  enable row level security;
revoke all on public.billing_rates, public.verification_usage, public.billing_statements from anon;
revoke all on public.billing_rates, public.verification_usage, public.billing_statements from authenticated;
grant select on public.billing_rates, public.billing_statements to authenticated;
grant select, insert on public.verification_usage to authenticated;

drop policy if exists rates_select on public.billing_rates;
create policy rates_select on public.billing_rates for select to authenticated using (public.can_see_billing());

drop policy if exists usage_select on public.verification_usage;
drop policy if exists usage_insert on public.verification_usage;
create policy usage_select on public.verification_usage for select to authenticated
  using (public.is_admin() or (partner_id = auth.uid() and public.can_see_billing()));
create policy usage_insert on public.verification_usage for insert to authenticated
  with check (partner_id = auth.uid()
              and exists (select 1 from public.profiles where id = auth.uid() and active = true and upper(role) = 'PARTNER'));

drop policy if exists statements_select on public.billing_statements;
create policy statements_select on public.billing_statements for select to authenticated
  using (public.is_admin() or (partner_id = auth.uid() and public.can_see_billing()));

create or replace function public.verification_usage_before_insert() returns trigger
language plpgsql as $$
begin
  new.partner_id := auth.uid();
  new.created_at := now();
  new.reference  := left(new.reference, 120);
  return new;
end $$;
drop trigger if exists trg_usage_bi on public.verification_usage;
create trigger trg_usage_bi before insert on public.verification_usage
  for each row execute function public.verification_usage_before_insert();

-- Reactivating a partner that was suspended by an unpaid closing restarts his subscription today
-- (the suspended period is not billed)
create or replace function public.profiles_reactivation_billing() returns trigger
language plpgsql as $$
begin
  if old.active = false and new.active = true and upper(new.role) = 'PARTNER'
     and exists (select 1 from public.billing_statements where partner_id = new.id and final) then
    new.subscription_start := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_profiles_reactivation on public.profiles;
create trigger trg_profiles_reactivation before update of active on public.profiles
  for each row execute function public.profiles_reactivation_billing();

-- 8.1 Internal: figures of one partner for a time window inside ONE calendar month (Africa/Casablanca).
--     Rates used = the ones in force at the end of the window (or now).
--     Subscription = fee x (days of the window after the subscription start) / days of the month.
--     Add-on: each (incident declared by the partner x open ticket of the same client) is charged ONCE,
--     in the window where the pair first exists (later of: incident declared, ticket opened).
create or replace function public.billing_compute(p_partner uuid, p_period date, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz     constant text := 'Africa/Casablanca';
  v_period date := date_trunc('month', p_period::timestamp)::date;
  v_next   date := (date_trunc('month', p_period::timestamp) + interval '1 month')::date;
  v_mstart timestamptz;
  v_mend   timestamptz;
  v_from   timestamptz;
  v_to     timestamptz;
  v_rate   public.billing_rates%rowtype;
  v_sub    timestamptz;
  v_days   integer;
  v_dim    integer;
  v_sub_amt numeric;
  v_chq integer; v_kyc integer;
  v_jur_base numeric; v_jur_amt numeric; v_jur_n integer; v_jur_items jsonb;
  v_rec_base numeric; v_rec_amt numeric; v_rec_n integer; v_rec_items jsonb;
begin
  v_mstart := v_period::timestamp at time zone v_tz;
  v_mend   := v_next::timestamp   at time zone v_tz;
  v_from   := greatest(p_from, v_mstart);
  v_to     := least(p_to, v_mend);

  select * into v_rate from public.billing_rates
   where effective_from <= least(greatest(v_to, v_from) - interval '1 microsecond', now())
   order by effective_from desc, id desc limit 1;
  if not found then
    select * into v_rate from public.billing_rates order by effective_from asc, id asc limit 1;
  end if;

  select subscription_start into v_sub from public.profiles where id = p_partner;
  v_dim := v_next - v_period;
  if v_from >= v_to then
    v_days := 0;
  else
    v_days := greatest((v_to at time zone v_tz)::date - greatest((v_from at time zone v_tz)::date, (v_sub at time zone v_tz)::date), 0);
  end if;
  v_sub_amt := round(v_rate.subscription_fee * v_days / v_dim, 2);

  select count(*) filter (where kind = 'CHEQUE'), count(*) filter (where kind = 'KYC')
    into v_chq, v_kyc
    from public.verification_usage
   where partner_id = p_partner and created_at >= v_from and created_at < v_to;

  with pairs as (
    select i.ref, cl.nom as client, ca.n as ticket, ca.kind, i.m_tot as base,
           greatest(i.created_at, ca.created_at) as ts
    from public.incidents i
    join public.cases ca   on ca.client_id = i.client_id
    join public.clients cl on cl.id = i.client_id
    where i.declarant_id = p_partner
      and ( case when ca.kind = 'Juridique' then ca.status not in ('Résolu', 'Clôturé')
                 else ca.status not in ('Payé', 'Échec / clôturé') end
            or ca.updated_at >= greatest(i.created_at, ca.created_at) )
  ), sel as (
    select * from pairs where ts >= v_from and ts < v_to
  )
  select
    coalesce(sum(base) filter (where kind = 'Juridique'), 0),
    (count(*) filter (where kind = 'Juridique'))::numeric * v_rate.juridique_fee,
    (count(*) filter (where kind = 'Juridique'))::integer,
    coalesce(jsonb_agg(jsonb_build_object('ref', ref, 'client', client, 'ticket', ticket, 'base', base,
                                          'amount', v_rate.juridique_fee) order by ts)
             filter (where kind = 'Juridique'), '[]'::jsonb),
    coalesce(sum(base) filter (where kind = 'Recouvrement'), 0),
    (count(*) filter (where kind = 'Recouvrement'))::numeric * v_rate.recouvrement_fee,
    (count(*) filter (where kind = 'Recouvrement'))::integer,
    coalesce(jsonb_agg(jsonb_build_object('ref', ref, 'client', client, 'ticket', ticket, 'base', base,
                                          'amount', v_rate.recouvrement_fee) order by ts)
             filter (where kind = 'Recouvrement'), '[]'::jsonb)
  into v_jur_base, v_jur_amt, v_jur_n, v_jur_items, v_rec_base, v_rec_amt, v_rec_n, v_rec_items
  from sel;

  return jsonb_build_object(
    'period', v_period, 'from', v_from, 'to', v_to,
    'rates', jsonb_build_object('subscription_fee', v_rate.subscription_fee, 'cheque_fee', v_rate.cheque_fee,
                                'kyc_fee', v_rate.kyc_fee, 'juridique_fee', v_rate.juridique_fee,
                                'recouvrement_fee', v_rate.recouvrement_fee),
    'subscription', jsonb_build_object('start', v_sub, 'start_date', (v_sub at time zone v_tz)::date, 'days', v_days,
                                       'days_in_month', v_dim, 'fee', v_rate.subscription_fee, 'amount', v_sub_amt),
    'cheque', jsonb_build_object('count', v_chq, 'unit', v_rate.cheque_fee, 'amount', v_chq * v_rate.cheque_fee),
    'kyc',    jsonb_build_object('count', v_kyc, 'unit', v_rate.kyc_fee,    'amount', v_kyc * v_rate.kyc_fee),
    'addon_jur', jsonb_build_object('fee', v_rate.juridique_fee, 'count', v_jur_n, 'base', v_jur_base,
                                    'amount', v_jur_amt, 'items', v_jur_items),
    'addon_rec', jsonb_build_object('fee', v_rate.recouvrement_fee, 'count', v_rec_n, 'base', v_rec_base,
                                    'amount', v_rec_amt, 'items', v_rec_items),
    'total', v_sub_amt + v_chq * v_rate.cheque_fee + v_kyc * v_rate.kyc_fee + v_jur_amt + v_rec_amt
  );
end $$;

-- 8.2 Internal: the part of the CURRENT month not yet covered by a statement (zero if the partner is
--     suspended or the month was closed as unpaid)
create or replace function public.billing_current(p_partner uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz constant text := 'Africa/Casablanca';
  v_m date := date_trunc('month', (now() at time zone v_tz))::date;
  v_mstart timestamptz; v_mend timestamptz; v_from timestamptz; v_active boolean;
begin
  v_mstart := v_m::timestamp at time zone v_tz;
  v_mend   := (v_m + interval '1 month')::timestamp at time zone v_tz;
  select active into v_active from public.profiles where id = p_partner;
  if coalesce(v_active, false) is not true
     or exists (select 1 from public.billing_statements where partner_id = p_partner and period = v_m and final) then
    v_from := v_mend;
  else
    select coalesce(max(period_to), v_mstart) into v_from
      from public.billing_statements where partner_id = p_partner and period = v_m;
    v_from := greatest(v_from, v_mstart);
  end if;
  return public.billing_compute(p_partner, v_m, v_from, v_mend);
end $$;

-- 8.3 Internal: generate the missing statements of one partner (finished months since the subscription start;
--     the remainder of a month that was closed early is generated as well, unless that closing was final)
create or replace function public.billing_generate(p_partner uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_tz constant text := 'Africa/Casablanca';
  v_sub timestamptz; v_name text; v_email text;
  v_cur date; v_m date; v_mstart timestamptz; v_mend timestamptz; v_from timestamptz;
  v_json jsonb; v_num text; v_rows integer; v_n integer := 0;
begin
  select subscription_start, coalesce(name, email), email into v_sub, v_name, v_email
    from public.profiles where id = p_partner and upper(role) = 'PARTNER';
  if not found then return 0; end if;
  v_cur := date_trunc('month', (now() at time zone v_tz))::date;
  v_m   := date_trunc('month', (v_sub at time zone v_tz))::date;
  while v_m < v_cur loop
    v_mstart := v_m::timestamp at time zone v_tz;
    v_mend   := (v_m + interval '1 month')::timestamp at time zone v_tz;
    if not exists (select 1 from public.billing_statements where partner_id = p_partner and period = v_m and final) then
      select coalesce(max(period_to), v_mstart) into v_from
        from public.billing_statements where partner_id = p_partner and period = v_m;
      v_from := greatest(v_from, v_mstart);
      if v_from < v_mend then
        v_json := public.billing_compute(p_partner, v_m, v_from, v_mend);
        v_num  := 'REL-' || to_char(v_m, 'YYYYMM') || '-' || lpad(nextval('public.statement_seq')::text, 4, '0');
        insert into public.billing_statements
          (number, partner_id, partner_name, partner_email, period, period_from, period_to, subscription_amount,
           cheque_count, cheque_amount, kyc_count, kyc_amount, addon_jur_amount, addon_rec_amount, total, detail)
        values
          (v_num, p_partner, v_name, v_email, v_m, v_from, v_mend,
           (v_json->'subscription'->>'amount')::numeric,
           (v_json->'cheque'->>'count')::integer, (v_json->'cheque'->>'amount')::numeric,
           (v_json->'kyc'->>'count')::integer,    (v_json->'kyc'->>'amount')::numeric,
           (v_json->'addon_jur'->>'amount')::numeric, (v_json->'addon_rec'->>'amount')::numeric,
           (v_json->>'total')::numeric, v_json)
        on conflict (partner_id, period_from) do nothing;
        get diagnostics v_rows = row_count;
        if v_rows > 0 then
          v_n := v_n + 1;
          insert into public.notifications (user_id, kind, title, message)
          values (p_partner, 'statement', 'Relevé mensuel disponible',
                  v_num || ' · ' || to_char(v_m, 'MM/YYYY') || ' · ' || (v_json->>'total') || ' MAD');
        end if;
      end if;
    end if;
    v_m := (v_m + interval '1 month')::date;
  end loop;
  return v_n;
end $$;

revoke all on function public.billing_compute(uuid, date, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.billing_current(uuid)  from public, anon, authenticated;
revoke all on function public.billing_generate(uuid) from public, anon, authenticated;

-- 8.4 Public functions
-- A partner generates his own missing statements; ADMIN generates everybody's (also run by pg_cron)
create or replace function public.ensure_my_statements() returns integer
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.can_see_billing() then return 0; end if;
  return public.billing_generate(auth.uid());
end $$;

create or replace function public.generate_monthly_statements() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; v_n integer := 0;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Action réservée aux administrateurs.';
  end if;
  for r in select id from public.profiles where active = true and upper(role) = 'PARTNER' loop
    v_n := v_n + public.billing_generate(r.id);
  end loop;
  return v_n;
end $$;

-- Rest of the current month (estimate) + unpaid statements. PARTNER: himself. ADMIN: the partner given.
create or replace function public.billing_preview(p_partner uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_target uuid; v_cur jsonb; v_unpaid numeric; v_cnt integer; v_name text; v_active boolean;
begin
  if public.is_admin() then
    v_target := p_partner;
    if v_target is null then raise exception 'Choisissez un partenaire.'; end if;
  elsif public.can_see_billing() then
    if p_partner is not null and p_partner <> auth.uid() then raise exception 'Accès refusé.'; end if;
    v_target := auth.uid();
  else
    raise exception 'Accès refusé.';
  end if;
  select coalesce(name, email), active into v_name, v_active from public.profiles where id = v_target and upper(role) = 'PARTNER';
  if not found then raise exception 'Ce compte n''est pas un partenaire.'; end if;

  v_cur := public.billing_current(v_target);
  select coalesce(sum(total), 0), count(*) into v_unpaid, v_cnt
    from public.billing_statements where partner_id = v_target and status = 'Émis';
  return jsonb_build_object('partner_id', v_target, 'partner_name', v_name, 'active', v_active, 'current', v_cur,
                            'unpaid_total', v_unpaid, 'unpaid_count', v_cnt,
                            'payable', v_unpaid + (v_cur->>'total')::numeric);
end $$;

-- ADMIN: one line per active partner, plus suspended partners who still owe money (for the dashboard card)
create or replace function public.billing_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r record; v_cur jsonb; v_unpaid numeric; v_out jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then raise exception 'Action réservée aux administrateurs.'; end if;
  for r in select p.id, coalesce(p.name, p.email) as nm, p.email, p.active from public.profiles p
           where upper(p.role) = 'PARTNER'
             and (p.active = true or exists (select 1 from public.billing_statements s where s.partner_id = p.id and s.status = 'Émis'))
           order by coalesce(p.name, p.email) loop
    v_cur := public.billing_current(r.id);
    select coalesce(sum(total), 0) into v_unpaid from public.billing_statements where partner_id = r.id and status = 'Émis';
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'partner_id', r.id, 'name', r.nm, 'email', r.email, 'active', r.active,
      'current_total', (v_cur->>'total')::numeric, 'unpaid_total', v_unpaid,
      'payable', v_unpaid + (v_cur->>'total')::numeric));
  end loop;
  return v_out;
end $$;

-- ADMIN: change the rates (a new version is added; closed statements are never rewritten)
drop function if exists public.set_billing_rates(numeric, numeric, numeric, numeric, numeric);
create or replace function public.set_billing_rates(
  p_subscription numeric, p_cheque numeric, p_kyc numeric, p_jur_fee numeric, p_rec_fee numeric)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not public.is_admin() then raise exception 'Action réservée aux administrateurs.'; end if;
  if p_subscription is null or p_cheque is null or p_kyc is null or p_jur_fee is null or p_rec_fee is null
     or p_subscription < 0 or p_cheque < 0 or p_kyc < 0 or p_jur_fee < 0 or p_rec_fee < 0 then
    raise exception 'Valeurs de tarifs invalides (montants >= 0).';
  end if;
  select coalesce(name, email) into v_name from public.profiles where id = auth.uid();
  insert into public.billing_rates (subscription_fee, cheque_fee, kyc_fee, juridique_fee, recouvrement_fee, changed_by, changed_by_name)
  values (p_subscription, p_cheque, p_kyc, p_jur_fee, p_rec_fee, auth.uid(), v_name);
  perform public.write_audit('Tarifs de facturation modifiés : abonnement ' || p_subscription || ' MAD, chèque ' || p_cheque
    || ' MAD, KYC ' || p_kyc || ' MAD, juridique ' || p_jur_fee || ' MAD, recouvrement ' || p_rec_fee || ' MAD');
  insert into public.notifications (user_id, kind, title, message)
  select id, 'rates', 'Tarifs de facturation mis à jour',
         'Abonnement ' || p_subscription || ' MAD/mois · chèque ' || p_cheque || ' MAD · KYC ' || p_kyc
         || ' MAD · juridique ' || p_jur_fee || ' MAD · recouvrement ' || p_rec_fee || ' MAD'
  from public.profiles where active = true and upper(role) = 'PARTNER';
end $$;

-- ADMIN: mark a statement paid / unpaid
create or replace function public.mark_statement_paid(p_id uuid, p_paid boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare st public.billing_statements%rowtype; v_name text;
begin
  if not public.is_admin() then raise exception 'Action réservée aux administrateurs.'; end if;
  select * into st from public.billing_statements where id = p_id for update;
  if not found then raise exception 'Relevé introuvable.'; end if;
  select coalesce(name, email) into v_name from public.profiles where id = auth.uid();
  update public.billing_statements
     set status = case when p_paid then 'Payé' else 'Émis' end,
         paid_at = case when p_paid then now() else null end,
         paid_by_name = case when p_paid then v_name else null end
   where id = p_id;
  perform public.write_audit('Relevé ' || st.number || ' (' || coalesce(st.partner_name, 'partenaire') || ') marqué '
                             || case when p_paid then 'payé' else 'non payé' end);
  if p_paid then
    insert into public.notifications (user_id, kind, title, message)
    values (st.partner_id, 'statement', 'Relevé réglé', st.number || ' · ' || st.total || ' MAD : paiement reçu, merci.');
  end if;
end $$;

-- ADMIN: close the payment of a partner NOW, even before the end of the month.
--   A statement is issued for the month up to this moment, then:
--   p_received = true  : this statement and every unpaid statement of the partner are marked paid; the account stays active
--   p_received = false : the statement stays unpaid and the partner account is DEACTIVATED (no login, no data access);
--                        the rest of the month is not billed
create or replace function public.close_billing(p_partner uuid, p_received boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_tz constant text := 'Africa/Casablanca';
  v_now timestamptz := now();
  v_m date := date_trunc('month', (now() at time zone 'Africa/Casablanca'))::date;
  v_mstart timestamptz; v_from timestamptz; v_json jsonb; v_num text; v_id uuid;
  v_name text; v_email text; v_admin text; v_paid_total numeric := 0; v_total numeric;
begin
  if not public.is_admin() then raise exception 'Action réservée aux administrateurs.'; end if;
  if p_received is null then raise exception 'Indiquez si le paiement a été reçu.'; end if;
  select coalesce(name, email), email into v_name, v_email from public.profiles where id = p_partner and upper(role) = 'PARTNER';
  if not found then raise exception 'Partenaire introuvable.'; end if;
  select coalesce(name, email) into v_admin from public.profiles where id = auth.uid();

  perform public.billing_generate(p_partner);                   -- finished months first
  if exists (select 1 from public.billing_statements where partner_id = p_partner and period = v_m and final) then
    raise exception 'Le mois en cours est déjà clôturé (paiement non reçu).';
  end if;
  v_mstart := v_m::timestamp at time zone v_tz;
  select coalesce(max(period_to), v_mstart) into v_from
    from public.billing_statements where partner_id = p_partner and period = v_m;
  v_from := greatest(v_from, v_mstart);

  v_json := public.billing_compute(p_partner, v_m, v_from, v_now);
  v_total := (v_json->>'total')::numeric;
  v_num := 'REL-' || to_char(v_m, 'YYYYMM') || '-' || lpad(nextval('public.statement_seq')::text, 4, '0');
  insert into public.billing_statements
    (number, partner_id, partner_name, partner_email, period, period_from, period_to, subscription_amount,
     cheque_count, cheque_amount, kyc_count, kyc_amount, addon_jur_amount, addon_rec_amount, total, detail,
     closed_early, final, close_note)
  values
    (v_num, p_partner, v_name, v_email, v_m, v_from, v_now,
     (v_json->'subscription'->>'amount')::numeric,
     (v_json->'cheque'->>'count')::integer, (v_json->'cheque'->>'amount')::numeric,
     (v_json->'kyc'->>'count')::integer,    (v_json->'kyc'->>'amount')::numeric,
     (v_json->'addon_jur'->>'amount')::numeric, (v_json->'addon_rec'->>'amount')::numeric,
     v_total, v_json, true, not p_received, nullif(btrim(p_note), ''))
  returning id into v_id;

  if p_received then
    select coalesce(sum(total), 0) into v_paid_total from public.billing_statements where partner_id = p_partner and status = 'Émis';
    update public.billing_statements set status = 'Payé', paid_at = v_now, paid_by_name = v_admin
     where partner_id = p_partner and status = 'Émis';
    perform public.write_audit('Clôture de paiement de ' || v_name || ' : paiement REÇU (' || v_paid_total || ' MAD, relevé ' || v_num || ')');
    insert into public.notifications (user_id, kind, title, message)
    values (p_partner, 'statement', 'Paiement reçu', 'Clôture ' || v_num || ' · ' || v_paid_total || ' MAD réglés, merci.');
  else
    update public.profiles set active = false where id = p_partner;
    -- also block the Supabase login itself (best effort: the profile flag and RLS already deny everything)
    begin
      update auth.users set banned_until = 'infinity' where id = p_partner;
    exception when others then
      raise notice 'auth.users non modifiable (%)', sqlerrm;
    end;
    perform public.write_audit('Clôture de paiement de ' || v_name || ' : paiement NON REÇU (relevé ' || v_num || ', '
                               || v_total || ' MAD) - compte désactivé');
  end if;
  return jsonb_build_object('statement', v_num, 'total', v_total, 'received', p_received,
                            'paid_total', v_paid_total, 'deactivated', not p_received);
end $$;

-- ADMIN: set the subscription start date of a partner (the subscription is prorated from that day)
create or replace function public.set_subscription_start(p_partner uuid, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not public.is_admin() then raise exception 'Action réservée aux administrateurs.'; end if;
  if p_date is null or p_date > current_date + 31 then raise exception 'Date invalide.'; end if;
  select coalesce(name, email) into v_name from public.profiles where id = p_partner and upper(role) = 'PARTNER';
  if not found then raise exception 'Partenaire introuvable.'; end if;
  update public.profiles set subscription_start = p_date::timestamp at time zone 'Africa/Casablanca' where id = p_partner;
  perform public.write_audit('Début d''abonnement de ' || v_name || ' fixé au ' || to_char(p_date, 'DD/MM/YYYY'));
end $$;

revoke all on function public.ensure_my_statements(), public.generate_monthly_statements(), public.billing_preview(uuid),
  public.billing_overview(), public.set_billing_rates(numeric, numeric, numeric, numeric, numeric),
  public.mark_statement_paid(uuid, boolean), public.close_billing(uuid, boolean, text),
  public.set_subscription_start(uuid, date) from public, anon;
grant execute on function public.ensure_my_statements(), public.generate_monthly_statements(), public.billing_preview(uuid),
  public.billing_overview(), public.set_billing_rates(numeric, numeric, numeric, numeric, numeric),
  public.mark_statement_paid(uuid, boolean), public.close_billing(uuid, boolean, text),
  public.set_subscription_start(uuid, date) to authenticated;

-- 8.5 Automatic end-of-month run (needs the pg_cron extension; if it is not available the statements are
-- generated anyway the first time a partner or the admin opens the dashboard on the next month)
do $$
begin
  begin
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'liliatrust-monthly-statements';
    perform cron.schedule('liliatrust-monthly-statements', '10 0 1 * *', 'select public.generate_monthly_statements()');
  exception when others then
    raise notice 'pg_cron indisponible (%) : les relevés seront générés à l''ouverture du tableau de bord.', sqlerrm;
  end;
end $$;

-- ============ 8b. TICKET STATUS FOR PARTNERS (read only) ============
-- A PARTNER cannot read the tickets table (except tickets he opened), but he may see the number and status
-- of the Juridique / Recouvrement ticket of each client. Nothing else (no firm, no initiator, no amounts).
create or replace function public.ticket_statuses() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_active_user() then raise exception 'Accès refusé.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('client_id', client_id, 'kind', kind, 'n', n, 'status', status))
                   from public.cases), '[]'::jsonb);
end $$;
revoke all on function public.ticket_statuses() from public, anon;
grant execute on function public.ticket_statuses() to authenticated;

-- ============ 8c. PAYMENT DECLARATIONS BY THE PARTNER (v7) ============
-- The PARTNER who declared an incident can always tell us that a payment was made (amount, date, note) and
-- attach proofs, even after the workflow changed. The team (ADMIN / AGENT) is notified; only an ADMIN
-- turns a declaration into a recorded payment (record_payment) or rejects it.
create table if not exists public.payment_declarations (
  id               uuid primary key default gen_random_uuid(),
  incident_id      uuid not null references public.incidents(id) on delete cascade,
  amount           numeric(14,2) not null check (amount > 0),
  paid_on          date,
  note             text,
  status           text not null default 'En attente' check (status in ('En attente','Confirmé','Refusé')),
  declared_by      uuid,
  declared_by_name text,
  reviewed_by_name text,
  reviewed_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists payment_declarations_idx on public.payment_declarations (incident_id);
alter table public.payment_declarations enable row level security;

create or replace function public.payment_declarations_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  if tg_op = 'INSERT' then
    new.status := 'En attente'; new.reviewed_by_name := null; new.reviewed_at := null;
    if auth.uid() is not null then
      select name, email into p from public.profiles where id = auth.uid() and active = true;
      if not found then raise exception 'Utilisateur non autorisé'; end if;
      new.declared_by := auth.uid(); new.declared_by_name := coalesce(p.name, p.email);
    end if;
  else
    if coalesce(current_setting('app.review_decl', true), '0') <> '1' and auth.uid() is not null then
      if new.incident_id is distinct from old.incident_id or new.status is distinct from old.status
         or new.declared_by is distinct from old.declared_by or new.reviewed_at is distinct from old.reviewed_at
         or new.reviewed_by_name is distinct from old.reviewed_by_name then
        raise exception 'Seuls le montant, la date et la note peuvent être modifiés.';
      end if;
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

create or replace function public.payment_declarations_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; cname text; amt numeric; verb text; uname text;
begin
  if tg_op = 'DELETE' then
    select ref, client_id into r from public.incidents where id = old.incident_id;
    amt := old.amount; verb := 'retirée'; uname := old.declared_by_name;
  else
    select ref, client_id into r from public.incidents where id = new.incident_id;
    amt := new.amount; uname := new.declared_by_name;
    if tg_op = 'INSERT' then verb := 'déclaré'; else verb := 'modifiée'; end if;
    if tg_op = 'UPDATE' and new.status is distinct from old.status then return null; end if;   -- review: see review_payment_declaration
  end if;
  if r.ref is null then return null; end if;
  select nom into cname from public.clients where id = r.client_id;
  perform public.write_audit('Paiement ' || verb || ' par le partenaire sur ' || r.ref || ' : ' || amt::text || ' MAD');
  insert into public.notifications (user_id, kind, title, message, incident_id)
  select p.id, 'payment_declared',
         case when tg_op = 'INSERT' then 'Paiement déclaré par un partenaire' when tg_op = 'UPDATE' then 'Déclaration de paiement modifiée' else 'Déclaration de paiement retirée' end,
         left(r.ref || ' · ' || coalesce(cname, 'client') || ' : ' || amt::text || ' MAD · ' || coalesce(uname, 'partenaire'), 500),
         case when tg_op = 'DELETE' then null else new.incident_id end
  from public.profiles p where p.active = true and upper(p.role) in ('ADMIN', 'AGENT') and (auth.uid() is null or p.id <> auth.uid());
  return null;
end $$;

drop trigger if exists trg_pdecl_before on public.payment_declarations;
create trigger trg_pdecl_before before insert or update on public.payment_declarations
  for each row execute function public.payment_declarations_before();
drop trigger if exists trg_pdecl_after on public.payment_declarations;
create trigger trg_pdecl_after after insert or update or delete on public.payment_declarations
  for each row execute function public.payment_declarations_after();

grant select, insert, update, delete on public.payment_declarations to authenticated;
revoke all on public.payment_declarations from anon;
drop policy if exists pdecl_select on public.payment_declarations;
drop policy if exists pdecl_insert on public.payment_declarations;
drop policy if exists pdecl_update on public.payment_declarations;
drop policy if exists pdecl_delete on public.payment_declarations;
create policy pdecl_select on public.payment_declarations for select to authenticated using (public.is_active_user());
-- only the PARTNER who declared the incident, whatever its workflow
create policy pdecl_insert on public.payment_declarations for insert to authenticated
  with check (public.is_active_user() and exists (
    select 1 from public.incidents i join public.profiles p on p.id = auth.uid() and upper(p.role) = 'PARTNER'
    where i.id = incident_id and i.declarant_id = auth.uid()));
-- he edits or withdraws his own declaration while it is still pending
create policy pdecl_update on public.payment_declarations for update to authenticated
  using (public.is_active_user() and declared_by = auth.uid() and status = 'En attente')
  with check (public.is_active_user() and declared_by = auth.uid() and status = 'En attente');
create policy pdecl_delete on public.payment_declarations for delete to authenticated
  using (public.is_active_user() and declared_by = auth.uid() and status = 'En attente');

-- ADMIN: confirm (records the payment, optionally sets Régularisé when settled) or reject a declaration
create or replace function public.review_payment_declaration(p_id uuid, p_approve boolean, p_mark_regularise boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare d record; uname text; r record;
begin
  if not public.is_admin() then raise exception 'Seul un administrateur peut traiter une déclaration de paiement.'; end if;
  select * into d from public.payment_declarations where id = p_id for update;
  if not found then raise exception 'Déclaration introuvable.'; end if;
  if d.status <> 'En attente' then raise exception 'Cette déclaration a déjà été traitée.'; end if;
  select coalesce(name, email) into uname from public.profiles where id = auth.uid();
  if p_approve then
    perform public.record_payment(d.incident_id, d.amount,
      coalesce(nullif(btrim(d.note), ''), 'Paiement déclaré par ' || coalesce(d.declared_by_name, 'le partenaire')), p_mark_regularise);
  end if;
  perform set_config('app.review_decl', '1', true);
  update public.payment_declarations
     set status = case when p_approve then 'Confirmé' else 'Refusé' end, reviewed_by_name = uname, reviewed_at = now()
   where id = p_id;
  perform set_config('app.review_decl', '0', true);
  select ref into r from public.incidents where id = d.incident_id;
  perform public.write_audit('Déclaration de paiement ' || case when p_approve then 'confirmée' else 'refusée' end
                             || ' sur ' || coalesce(r.ref, 'incident') || ' : ' || d.amount::text || ' MAD');
  if d.declared_by is not null then
    insert into public.notifications (user_id, kind, title, message, incident_id)
    values (d.declared_by, 'payment', case when p_approve then 'Paiement confirmé' else 'Paiement non confirmé' end,
            left(coalesce(r.ref, 'incident') || ' : votre déclaration de ' || d.amount::text || ' MAD a été '
                 || case when p_approve then 'confirmée et enregistrée.' else 'refusée par l''équipe LiliaTrust.' end, 500), d.incident_id);
  end if;
end $$;
revoke all on function public.review_payment_declaration(uuid, boolean, boolean) from public, anon;
grant execute on function public.review_payment_declaration(uuid, boolean, boolean) to authenticated;

-- proofs: the declarant can also remove HIS OWN proofs (file + metadata), whatever the workflow
grant delete on public.incident_files to authenticated;
drop policy if exists files_delete on public.incident_files;
create policy files_delete on public.incident_files for delete to authenticated
  using (public.is_active_user() and (public.is_admin() or uploaded_by = auth.uid()));
drop policy if exists "incident files delete" on storage.objects;
create policy "incident files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'incident-files' and public.is_active_user() and (
    public.is_admin()
    or exists (select 1 from public.incident_files f where f.path = name and f.uploaded_by = auth.uid())));

create or replace function public.incident_files_after_delete() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  select ref into r from public.incidents where id = old.incident_id;
  perform public.write_audit('Pièce jointe retirée de ' || coalesce(r, 'incident') || ' : ' || old.name);
  return null;
end $$;
drop trigger if exists trg_incident_files_ad on public.incident_files;
create trigger trg_incident_files_ad after delete on public.incident_files
  for each row execute function public.incident_files_after_delete();

-- ============ 10. v9: COMPLIANCE, REPORTS, INVOICES, DUPLICATES, SLA, REASSIGNMENT ============

-- 10.1 Settings (one row): legal identity of the issuer, CNDP details, VAT rate, retention, terms version
create table if not exists public.app_settings (
  id               integer primary key default 1 check (id = 1),
  legal_name       text not null default 'LiliaTrust',
  legal_form       text,
  ice              text,
  if_fiscal        text,
  rc               text,
  patente          text,
  address          text,
  city             text,
  phone            text,
  email            text,
  rib              text,
  cndp_receipt     text,                      -- n° de récépissé de déclaration CNDP (loi 09-08)
  dpo_email        text,                      -- contact pour exercer les droits d'accès, rectification, opposition
  vat_rate         numeric(5,2) not null default 20 check (vat_rate >= 0 and vat_rate <= 100),
  payment_terms    text not null default 'Paiement à réception de la facture.',
  retention_months integer not null default 60 check (retention_months between 6 and 240),
  terms_version    integer not null default 1,
  updated_at       timestamptz not null default now()
);
insert into public.app_settings (id) values (1) on conflict (id) do nothing;
alter table public.app_settings enable row level security;
grant select, update on public.app_settings to authenticated;
revoke all on public.app_settings from anon;
drop policy if exists settings_select on public.app_settings;
drop policy if exists settings_update on public.app_settings;
create policy settings_select on public.app_settings for select to authenticated using (public.is_active_user());
create policy settings_update on public.app_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.app_settings_before_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.id := 1; new.updated_at := now();
  return new;
end $$;
create or replace function public.app_settings_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.write_audit('Paramètres légaux et de conformité modifiés');
  return null;
end $$;
drop trigger if exists trg_settings_bu on public.app_settings;
create trigger trg_settings_bu before update on public.app_settings for each row execute function public.app_settings_before_update();
drop trigger if exists trg_settings_au on public.app_settings;
create trigger trg_settings_au after update on public.app_settings for each row execute function public.app_settings_audit();

-- 10.2 Consent: every user accepts the current terms (mentions légales / confidentialité) once per version
alter table public.profiles add column if not exists consent_version integer;
alter table public.profiles add column if not exists consent_at timestamptz;

create or replace function public.accept_terms() returns integer
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if not public.is_active_user() then raise exception 'Accès refusé.'; end if;
  select terms_version into v from public.app_settings where id = 1;
  update public.profiles set consent_version = v, consent_at = now() where id = auth.uid();
  perform public.write_audit('Consentement : conditions d''utilisation et politique de confidentialité acceptées (version ' || v || ')');
  return v;
end $$;
revoke all on function public.accept_terms() from public, anon;
grant execute on function public.accept_terms() to authenticated;

-- ADMIN can ask everybody to accept again (new version of the terms)
create or replace function public.bump_terms_version() returns integer
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if not public.is_admin() then raise exception 'Réservé à un administrateur.'; end if;
  update public.app_settings set terms_version = terms_version + 1 where id = 1 returning terms_version into v;
  perform public.write_audit('Nouvelle version des conditions d''utilisation : ' || v);
  return v;
end $$;
revoke all on function public.bump_terms_version() from public, anon;
grant execute on function public.bump_terms_version() to authenticated;

-- 10.3 Right to be forgotten: anonymise or erase a client; retention policy
alter table public.clients add column if not exists anonymized_at timestamptz;

create or replace function public.scrub_name(p_old text, p_new text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_old is null or length(btrim(p_old)) < 3 then return; end if;
  update public.audit_log set action = replace(action, p_old, p_new) where position(p_old in action) > 0;
  update public.notifications set message = replace(message, p_old, p_new), title = replace(title, p_old, p_new)
   where position(p_old in message) > 0 or position(p_old in title) > 0;
end $$;
revoke all on function public.scrub_name(text, text) from public, anon, authenticated;

create or replace function public.anonymize_client_internal(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c record; newname text;
begin
  select * into c from public.clients where id = p_id for update;
  if not found then raise exception 'Client introuvable.'; end if;
  if c.anonymized_at is not null then return; end if;
  newname := 'Client anonymisé ' || upper(left(md5(p_id::text), 6));
  perform set_config('app.anonymize', '1', true);
  update public.incidents set description = null, ref_piece = null where client_id = p_id;
  perform set_config('app.anonymize', '0', true);
  delete from public.incident_files where incident_id in (select id from public.incidents where client_id = p_id);
  update public.incident_payments set note = null where incident_id in (select id from public.incidents where client_id = p_id);
  update public.payment_declarations set note = null where incident_id in (select id from public.incidents where client_id = p_id);
  update public.clients
     set nom = newname, rc_cne = 'ANONYMISÉ', ice = null, if_fiscal = null, phone1 = null, phone2 = null,
         email = null, adresse = null, rib = null, anonymized_at = now()
   where id = p_id;
  perform public.scrub_name(c.nom, newname);
end $$;
revoke all on function public.anonymize_client_internal(uuid) from public, anon, authenticated;

create or replace function public.anonymize_client(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Réservé à un administrateur.'; end if;
  perform public.anonymize_client_internal(p_id);
  perform public.write_audit('Client anonymisé (' || upper(left(md5(p_id::text), 6)) || ') à la demande de l''administrateur');
end $$;
revoke all on function public.anonymize_client(uuid) from public, anon;
grant execute on function public.anonymize_client(uuid) to authenticated;

-- Erasure: the client, its incidents (history, payments, declarations, attachment records) and tickets disappear.
-- The files in the storage bucket are removed by the application before this call.
create or replace function public.erase_client(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c record; tag text;
begin
  if not public.is_admin() then raise exception 'Réservé à un administrateur.'; end if;
  select * into c from public.clients where id = p_id for update;
  if not found then raise exception 'Client introuvable.'; end if;
  tag := upper(left(md5(p_id::text), 6));
  delete from public.cases where client_id = p_id;
  delete from public.incidents where client_id = p_id;
  delete from public.clients where id = p_id;
  perform public.scrub_name(c.nom, 'Client effacé ' || tag);
  perform public.write_audit('Client effacé (' || tag || ') : incidents, dossiers et pièces supprimés');
end $$;
revoke all on function public.erase_client(uuid) from public, anon;
grant execute on function public.erase_client(uuid) to authenticated;

-- Clients with no activity for retention_months, all their incidents closed (Régularisé / Rejeté)
create or replace function public.retention_candidates() returns table (id uuid, nom text, last_activity timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare m integer;
begin
  if not public.is_admin() then raise exception 'Réservé à un administrateur.'; end if;
  select a.retention_months into m from public.app_settings a where a.id = 1;
  return query
    select c.id, c.nom, greatest(c.created_at, coalesce(max(i.updated_at), c.created_at)) as la
    from public.clients c
    left join public.incidents i on i.client_id = c.id
    where c.anonymized_at is null
    group by c.id, c.nom, c.created_at
    having bool_and(i.workflow in ('Régularisé', 'Rejeté')) is not false
       and greatest(c.created_at, coalesce(max(i.updated_at), c.created_at)) < now() - make_interval(months => m)
    order by la;
end $$;
revoke all on function public.retention_candidates() from public, anon;
grant execute on function public.retention_candidates() to authenticated;

create or replace function public.apply_retention() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m integer; r record; n integer := 0; a integer;
begin
  if not public.is_admin() then raise exception 'Réservé à un administrateur.'; end if;
  select retention_months into m from public.app_settings where id = 1;
  for r in select * from public.retention_candidates() loop
    perform public.anonymize_client_internal(r.id); n := n + 1;
  end loop;
  delete from public.audit_log where created_at < now() - make_interval(months => m);
  get diagnostics a = row_count;
  perform public.write_audit('Politique de conservation appliquée (' || m || ' mois) : ' || n || ' client(s) anonymisé(s), ' || a || ' ligne(s) de journal supprimée(s)');
  return jsonb_build_object('anonymized', n, 'audit_deleted', a, 'months', m);
end $$;
revoke all on function public.apply_retention() from public, anon;
grant execute on function public.apply_retention() to authenticated;

-- 10.4 Duplicate detection: same RC, ICE or phone under another name
create or replace function public.norm_id(p text) returns text
language sql immutable as $$ select nullif(lower(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), '') $$;
create or replace function public.norm_phone(p text) returns text
language sql immutable as $$
  select case when length(d) >= 9 then right(d, 9) else nullif(d, '') end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) x
$$;

create or replace function public.find_client_duplicates(p_nom text, p_rc text, p_ice text, p_phone text)
returns table (id uuid, nom text, reasons text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_active_user() then raise exception 'Accès refusé.'; end if;
  return query
    select c.id, c.nom,
           array_remove(array[
             case when public.norm_id(p_rc)  is not null and public.norm_id(c.rc_cne) = public.norm_id(p_rc)  then 'RC / CNE' end,
             case when public.norm_id(p_ice) is not null and public.norm_id(c.ice)    = public.norm_id(p_ice) then 'ICE' end,
             case when public.norm_phone(p_phone) is not null
                   and (public.norm_phone(c.phone1) = public.norm_phone(p_phone) or public.norm_phone(c.phone2) = public.norm_phone(p_phone)) then 'Téléphone' end
           ], null)
    from public.clients c
    where c.anonymized_at is null
      and lower(btrim(c.nom)) <> lower(btrim(coalesce(p_nom, '')))
      and ( (public.norm_id(p_rc)  is not null and public.norm_id(c.rc_cne) = public.norm_id(p_rc))
         or (public.norm_id(p_ice) is not null and public.norm_id(c.ice)    = public.norm_id(p_ice))
         or (public.norm_phone(p_phone) is not null
             and (public.norm_phone(c.phone1) = public.norm_phone(p_phone) or public.norm_phone(c.phone2) = public.norm_phone(p_phone))) )
    order by c.nom;
end $$;
revoke all on function public.find_client_duplicates(text, text, text, text) from public, anon;
grant execute on function public.find_client_duplicates(text, text, text, text) to authenticated;

-- Existing duplicates (ADMIN / AGENT review list)
create or replace function public.duplicate_clients() returns table (field text, value text, client_id uuid, nom text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Accès refusé.'; end if;
  return query
  with k as (
    select 'RC / CNE'::text f, public.norm_id(rc_cne) v, c.id cid, c.nom n from public.clients c where c.anonymized_at is null
    union all select 'ICE', public.norm_id(ice), c.id, c.nom from public.clients c where c.anonymized_at is null
    union all select 'Téléphone', public.norm_phone(phone1), c.id, c.nom from public.clients c where c.anonymized_at is null
    union all select 'Téléphone', public.norm_phone(phone2), c.id, c.nom from public.clients c where c.anonymized_at is null
  ), g as (
    select f, v from k where v is not null group by f, v having count(distinct cid) > 1
  )
  select distinct k.f, k.v, k.cid, k.n from k join g on g.f = k.f and g.v = k.v order by 1, 2, 4;
end $$;
revoke all on function public.duplicate_clients() from public, anon;
grant execute on function public.duplicate_clients() to authenticated;

-- 10.5 SLA: a ticket still "Nouveau" and not taken in charge after 48 h alerts ADMIN and AGENT (once per ticket)
alter table public.cases add column if not exists sla_alerted_at timestamptz;

create or replace function public.sla_check() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  if not public.is_staff() then return 0; end if;
  for r in
    select c.id, c.n, c.kind, cl.nom
      from public.cases c join public.clients cl on cl.id = c.client_id
     where c.status = 'Nouveau' and c.firm_id is null and c.sla_alerted_at is null
       and c.created_at < now() - interval '48 hours'
     for update of c skip locked
  loop
    update public.cases set sla_alerted_at = now() where id = r.id;
    insert into public.notifications (user_id, kind, title, message, case_kind)
    select p.id, 'sla', 'Délai de 48 h dépassé',
           r.n || ' · ' || r.nom || ' : aucune prise en charge depuis plus de 48 h', r.kind
    from public.profiles p where p.active = true and upper(p.role) in ('ADMIN', 'AGENT');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.sla_check() from public, anon;
grant execute on function public.sla_check() to authenticated;

-- 10.6 An ADMIN reassigns a ticket (already assigned to a firm) to another AGENT, e.g. when the owner is absent
create or replace function public.reassign_case(p_case uuid, p_agent uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c record; a record; old_owner uuid;
begin
  if not public.is_admin() then raise exception 'Réservé à un administrateur.'; end if;
  select * into c from public.cases where id = p_case for update;
  if not found then raise exception 'Dossier introuvable.'; end if;
  if c.firm_id is null then raise exception 'Ce dossier n''est pas encore pris en charge : assignez-lui d''abord une société.'; end if;
  select id, coalesce(name, email) as nm into a from public.profiles where id = p_agent and active = true and upper(role) = 'AGENT';
  if not found then raise exception 'Agent introuvable ou désactivé.'; end if;
  old_owner := c.assigned_by;
  if old_owner = p_agent then return; end if;
  perform set_config('app.reassign', '1', true);
  update public.cases set assigned_by = a.id, assigned_by_name = a.nm, assigned_by_role = 'AGENT' where id = p_case;
  perform set_config('app.reassign', '0', true);
  perform public.write_audit('Dossier ' || c.n || ' réattribué à ' || a.nm);
  insert into public.notifications (user_id, kind, title, message, case_kind)
  values (a.id, 'ticket_firm', 'Dossier réattribué', c.n || ' vous a été confié par un administrateur', c.kind);
  if old_owner is not null and old_owner <> a.id then
    insert into public.notifications (user_id, kind, title, message, case_kind)
    values (old_owner, 'ticket_firm', 'Dossier réattribué', c.n || ' a été confié à ' || a.nm || ' par un administrateur', c.kind);
  end if;
end $$;
revoke all on function public.reassign_case(uuid, uuid) from public, anon;
grant execute on function public.reassign_case(uuid, uuid) to authenticated;

-- 10.7 Monthly report of a partner (incidents, recovered amounts, verifications); partner himself, ADMIN and AGENT
create or replace function public.partner_report(p_partner uuid, p_month date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d0 timestamptz; d1 timestamptz; prof record; res jsonb;
begin
  if not public.is_active_user() then raise exception 'Accès refusé.'; end if;
  if auth.uid() <> p_partner and not public.is_staff() then raise exception 'Accès refusé.'; end if;
  select id, name, email, industry, phone, adresse into prof from public.profiles where id = p_partner and upper(role) = 'PARTNER';
  if not found then raise exception 'Partenaire introuvable.'; end if;
  d0 := date_trunc('month', p_month)::timestamp at time zone 'Africa/Casablanca';
  d1 := (date_trunc('month', p_month) + interval '1 month')::timestamp at time zone 'Africa/Casablanca';
  select jsonb_build_object(
    'partner', jsonb_build_object('id', prof.id, 'name', prof.name, 'email', prof.email, 'industry', prof.industry, 'phone', prof.phone, 'adresse', prof.adresse),
    'month', to_char(date_trunc('month', p_month), 'YYYY-MM'),
    'declared', coalesce((select jsonb_agg(jsonb_build_object('ref', i.ref, 'client', cl.nom, 'cat', i.cat, 'type', i.type,
                 'm_tot', i.m_tot, 'm_paye', i.m_paye, 'workflow', i.workflow, 'date', i.incident_date) order by i.created_at)
               from public.incidents i join public.clients cl on cl.id = i.client_id
               where i.declarant_id = p_partner and i.created_at >= d0 and i.created_at < d1), '[]'::jsonb),
    'recovered', coalesce((select jsonb_agg(jsonb_build_object('ref', i.ref, 'client', cl.nom, 'amount', p.amount, 'at', p.created_at) order by p.created_at)
               from public.incident_payments p join public.incidents i on i.id = p.incident_id
               join public.clients cl on cl.id = i.client_id
               where i.declarant_id = p_partner and p.created_at >= d0 and p.created_at < d1), '[]'::jsonb),
    'verifications', jsonb_build_object(
      'cheque', (select count(*) from public.verification_usage u where u.partner_id = p_partner and u.kind = 'CHEQUE' and u.created_at >= d0 and u.created_at < d1),
      'kyc',    (select count(*) from public.verification_usage u where u.partner_id = p_partner and u.kind = 'KYC'    and u.created_at >= d0 and u.created_at < d1)),
    'portfolio', jsonb_build_object(
      'open_count', (select count(*) from public.incidents i where i.declarant_id = p_partner and i.workflow not in ('Régularisé', 'Rejeté')),
      'open_rest',  (select coalesce(sum(i.m_rest), 0) from public.incidents i where i.declarant_id = p_partner and i.workflow not in ('Régularisé', 'Rejeté')),
      'by_workflow', coalesce((select jsonb_object_agg(w, n) from (select i.workflow w, count(*) n from public.incidents i where i.declarant_id = p_partner group by 1) x), '{}'::jsonb)),
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('n', ca.n, 'kind', ca.kind, 'status', ca.status, 'client', cl.nom) order by ca.created_at)
               from public.cases ca join public.clients cl on cl.id = ca.client_id
               where ca.client_id in (select client_id from public.incidents where declarant_id = p_partner)
                 and (ca.created_at >= d0 and ca.created_at < d1 or ca.status not in ('Résolu', 'Clôturé', 'Payé', 'Échec / clôturé'))), '[]'::jsonb)
  ) into res;
  return res;
end $$;
revoke all on function public.partner_report(uuid, date) from public, anon;
grant execute on function public.partner_report(uuid, date) to authenticated;

-- 10.8 Official invoices (gap-free numbering per year, Moroccan VAT), issued from a billing statement
create table if not exists public.invoice_counters (
  year integer primary key,
  last integer not null default 0
);
alter table public.invoice_counters enable row level security;
revoke all on public.invoice_counters from anon, authenticated;

create table if not exists public.invoices (
  id            uuid primary key default gen_random_uuid(),
  number        text not null unique,
  statement_id  uuid not null unique references public.billing_statements(id) on delete restrict,
  partner_id    uuid not null references auth.users(id) on delete restrict,
  partner_name  text,
  partner_email text,
  partner_address text,
  partner_ice   text,
  issue_date    date not null,
  period_label  text,
  lines         jsonb not null default '[]'::jsonb,
  amount_ht     numeric(14,2) not null,
  vat_rate      numeric(5,2) not null,
  vat_amount    numeric(14,2) not null,
  amount_ttc    numeric(14,2) not null,
  seller        jsonb not null,
  payment_terms text,
  issued_by     uuid,
  created_at    timestamptz not null default now()
);
create index if not exists invoices_partner_idx on public.invoices (partner_id);
alter table public.invoices enable row level security;
grant select on public.invoices to authenticated;
revoke all on public.invoices from anon;
drop policy if exists invoices_select on public.invoices;
create policy invoices_select on public.invoices for select to authenticated
  using (public.is_active_user() and (partner_id = auth.uid() or public.is_admin()));
-- no insert / update / delete policy: invoices are immutable and created only by issue_invoice()

create or replace function public.issue_invoice(p_statement uuid, p_partner_ice text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare st record; s record; inv uuid; yr integer; n integer; vr numeric; ht numeric; vat numeric; lines jsonb := '[]'::jsonb;
        lbl text; padr text; ice text;
begin
  if not public.can_see_billing() then raise exception 'Accès refusé.'; end if;
  select * into st from public.billing_statements where id = p_statement;
  if not found then raise exception 'Relevé introuvable.'; end if;
  if st.partner_id <> auth.uid() and not public.is_admin() then raise exception 'Accès refusé.'; end if;
  select id into inv from public.invoices where statement_id = p_statement;
  if found then return inv; end if;
  select * into s from public.app_settings where id = 1;
  if coalesce(btrim(s.legal_name), '') = '' or coalesce(btrim(s.ice), '') = '' or coalesce(btrim(s.address), '') = '' then
    raise exception 'Les informations légales de l''émetteur (raison sociale, ICE, adresse) ne sont pas renseignées : Administration > Conformité.';
  end if;
  vr := s.vat_rate; ht := st.total; vat := round(ht * vr / 100, 2);
  lbl := to_char(st.period, 'YYYY-MM');
  if st.subscription_amount > 0 then lines := lines || jsonb_build_array(jsonb_build_object('label', 'Abonnement plateforme LiliaTrust', 'qty', 1, 'amount', st.subscription_amount)); end if;
  if st.cheque_amount > 0 then lines := lines || jsonb_build_array(jsonb_build_object('label', 'Vérifications de chèques', 'qty', st.cheque_count, 'amount', st.cheque_amount)); end if;
  if st.kyc_amount > 0 then lines := lines || jsonb_build_array(jsonb_build_object('label', 'Vérifications KYC', 'qty', st.kyc_count, 'amount', st.kyc_amount)); end if;
  if st.addon_jur_amount > 0 then lines := lines || jsonb_build_array(jsonb_build_object('label', 'Service complémentaire : dossier juridique', 'qty', 1, 'amount', st.addon_jur_amount)); end if;
  if st.addon_rec_amount > 0 then lines := lines || jsonb_build_array(jsonb_build_object('label', 'Service complémentaire : recouvrement', 'qty', 1, 'amount', st.addon_rec_amount)); end if;
  yr := extract(year from (now() at time zone 'Africa/Casablanca'))::integer;
  insert into public.invoice_counters (year, last) values (yr, 1)
    on conflict (year) do update set last = public.invoice_counters.last + 1 returning last into n;
  select adresse into padr from public.profiles where id = st.partner_id;
  ice := nullif(btrim(p_partner_ice), '');
  insert into public.invoices (number, statement_id, partner_id, partner_name, partner_email, partner_address, partner_ice, issue_date, period_label,
                               lines, amount_ht, vat_rate, vat_amount, amount_ttc, seller, payment_terms, issued_by)
  values ('FAC-' || yr || '-' || lpad(n::text, 5, '0'), p_statement, st.partner_id, st.partner_name, st.partner_email, padr, ice,
          (now() at time zone 'Africa/Casablanca')::date, lbl, lines, ht, vr, vat, ht + vat,
          to_jsonb(s) - 'id' - 'updated_at' - 'retention_months' - 'terms_version' - 'cndp_receipt' - 'dpo_email', s.payment_terms, auth.uid())
  returning id into inv;
  perform public.write_audit('Facture émise pour le relevé ' || st.number);
  return inv;
end $$;
revoke all on function public.issue_invoice(uuid, text) from public, anon;
grant execute on function public.issue_invoice(uuid, text) to authenticated;

-- ============ 11. QUICK CHECK (rowsecurity must be true on all tables) ============
select tablename, rowsecurity from pg_tables
where schemaname = 'public'
  and tablename in ('clients','incidents','incident_history','incident_payments','incident_files',
                    'firms','cases','audit_log','notifications',
                    'billing_rates','verification_usage','billing_statements','payment_declarations','app_settings','invoices','invoice_counters')
order by tablename;


-- =====================================================================
-- 11. v10 - Partner activity profile (website, description, logo, contact)
-- =====================================================================
alter table public.profiles
  add column if not exists website       text,
  add column if not exists description   text,
  add column if not exists contact_email text,
  add column if not exists logo_data     text;

-- A PARTNER edits ONLY these fields of his own profile (no direct UPDATE right on profiles)
create or replace function public.update_my_profile(
  p_phone text, p_contact_email text, p_website text, p_description text, p_logo text)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text; v_phone text; v_mail text; v_web text; v_desc text; v_logo text;
begin
  select upper(role) into v_role from public.profiles where id = auth.uid() and active = true;
  if v_role is distinct from 'PARTNER' then raise exception 'Action réservée aux partenaires.'; end if;
  v_phone := nullif(btrim(coalesce(p_phone, '')), '');
  v_mail  := nullif(btrim(coalesce(p_contact_email, '')), '');
  v_web   := nullif(btrim(coalesce(p_website, '')), '');
  v_desc  := nullif(btrim(coalesce(p_description, '')), '');
  v_logo  := nullif(coalesce(p_logo, ''), '');
  if v_phone is not null and (length(v_phone) > 40 or v_phone !~ '^[0-9+()./ -]+$') then raise exception 'Téléphone invalide.'; end if;
  if v_mail is not null and (length(v_mail) > 200 or v_mail !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'Email invalide.'; end if;
  if v_web is not null and (length(v_web) > 300 or v_web !~* '^https?://[^\s]+$') then raise exception 'Site web invalide (http:// ou https://).'; end if;
  if v_desc is not null and length(v_desc) > 1500 then raise exception 'Description trop longue (1500 caractères max).'; end if;
  if v_logo is not null and (length(v_logo) > 200000 or v_logo !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$') then
    raise exception 'Logo invalide (PNG, JPEG ou WebP, taille réduite).';
  end if;
  update public.profiles
     set phone = v_phone, contact_email = v_mail, website = v_web, description = v_desc, logo_data = v_logo
   where id = auth.uid();
  perform public.write_audit('Profil d’activité du partenaire mis à jour');
end $$;
revoke all on function public.update_my_profile(text, text, text, text, text) from public, anon;
grant execute on function public.update_my_profile(text, text, text, text, text) to authenticated;

-- =====================================================================
-- 12. v10 - Security Advisor hardening
--     (a) every function in schema public gets a fixed search_path (no "Function Search Path Mutable")
--     (b) EXECUTE is removed from PUBLIC / anon: only signed-in users (and the server role) may call functions
--     (c) SECURITY DEFINER functions that the app never calls directly (triggers, internal helpers) lose EXECUTE
--         for signed-in users too: they keep working (triggers and definer-to-definer calls do not need it).
--         Kept for 'authenticated': the RPCs called by the front end + the helpers used inside RLS policies
--         (policies run with the caller's rights). Those remaining ones are flagged by the linter "by design":
--         each one checks the caller's role itself.
--     Idempotent. Keep this section LAST so that functions created above are covered.
-- =====================================================================
do $$
declare
  f record; has_sr boolean;
  keep text[] := array[
    -- called by the front end (supabase.rpc)
    'accept_terms','anonymize_client','apply_retention','billing_overview','billing_preview','bump_terms_version',
    'clear_my_read_notifications','close_billing','duplicate_clients','ensure_my_statements','erase_client',
    'find_client_duplicates','generate_monthly_statements','issue_invoice','mark_statement_paid','partner_report',
    'purge_old_notifications','reassign_case','record_payment','retention_candidates','review_payment_declaration',
    'set_billing_rates','set_subscription_start','sla_check','ticket_statuses','update_my_profile',
    -- used inside RLS policies (evaluated with the caller's rights)
    'is_admin','is_staff','is_active_user','is_active_admin','can_see_billing','agent_can_handle_client','partner_has_incident_on'
  ];
begin
  for f in
    select p.oid::regprocedure as sig, p.proconfig, p.proname, p.prosecdef
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    select exists (select 1 from unnest(coalesce(f.proconfig, '{}'::text[])) c where c like 'search_path=%') into has_sr;
    if not has_sr then
      execute format('alter function %s set search_path = public', f.sig);
    end if;
    execute format('revoke execute on function %s from public, anon', f.sig);
    if f.prosecdef and not (f.proname = any(keep)) then
      execute format('revoke execute on function %s from authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from public, anon;
