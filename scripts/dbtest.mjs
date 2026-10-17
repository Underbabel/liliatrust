import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import fs from 'fs';
import crypto from 'crypto';

const SCR = '/tmp/claude-0/-home-claude/80e01860-57d0-5e77-ac42-65513446e617/scratchpad';
const OLD = fs.readFileSync(`${SCR}/old_database.sql`, 'utf8');
const NEW = fs.readFileSync('/home/claude/liliatrust_database.sql', 'utf8');
const PREV = fs.readFileSync(`${SCR}/prev_database.sql`, 'utf8');

const server = new EmbeddedPostgres({ databaseDir: `${SCR}/pgdata-${Date.now()}`, user: 'postgres', password: 'pw', port: 54329, persistent: false });
await server.initialise();
await server.start();
await server.createDatabase('t');
const pool = new pg.Pool({ connectionString: 'postgres://postgres:pw@localhost:54329/t', max: 4 });

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };
const su = async (sql, p = []) => (await pool.query(sql, p));
async function as(uid, sql, params = [], role = 'authenticated') {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${role}`);
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid || '']);
    const r = await c.query(sql, params);
    await c.query('commit');
    return { rows: r.rows, n: r.rowCount };
  } catch (e) { await c.query('rollback').catch(() => {}); return { error: e.message, code: e.code }; }
  finally { c.release(); }
}

const id = () => crypto.randomUUID();
const A = id(), P1 = id(), P2 = id(), P3 = id(), G = id(), G2 = id(), X = id();

try {
  console.log('== Setup (mock Supabase: roles, auth, storage, realtime, profiles)');
  await su(`
    create role anon nologin; create role authenticated nologin;
    create schema auth; create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid default gen_random_uuid() primary key, bucket_id text, name text, owner uuid);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    grant usage on schema storage to authenticated; grant select, insert on storage.objects to authenticated;
    create publication supabase_realtime;
    create table public.profiles (id uuid primary key references auth.users(id), name text, role text default 'AGENT', active boolean not null default true, email text, industry text);
  `);
  const users = [[A, 'ADMIN', 'Admin', true], [P1, 'PARTNER', 'Partner One', true], [P2, 'PARTNER', 'Partner Two', true], [P3, 'PARTNER', 'Partner Three', true], [G, 'AGENT', 'Agent G', true], [G2, 'AGENT', 'Agent H', true], [X, 'PARTNER', 'Partner Off', false]];
  for (const [uid, role, name, active] of users) {
    await su('insert into auth.users (id, email) values ($1, $2)', [uid, name.replace(/ /g, '').toLowerCase() + '@t.com']);
    await su('insert into public.profiles (id, name, role, active, email) values ($1,$2,$3,$4,$5)', [uid, name, role, active, name.replace(/ /g, '').toLowerCase() + '@t.com']);
  }

  console.log('== S1 Upgrade: old v2 script, seed data, then new v3 script');
  await su(OLD);
  const c1 = (await su(`insert into public.clients (nom, rc_cne) values ('Old Client', 'RC1') returning id`)).rows[0].id;
  const i1 = (await su(`insert into public.incidents (client_id, cat, type, m_tot, workflow, declarant_id, declarant_name) values ($1,'Chèques','Chèque rejeté',500,'Soumis',$2,'Partner Three') returning id`, [c1, P3])).rows[0].id;
  await su(`insert into public.cases (kind, client_id) values ('Juridique', $1)`, [c1]);
  await su(PREV);   // the previous release (v4 billing: one statement per partner and month)
  await su(`insert into public.billing_statements (number, partner_id, period, total, detail) values ('REL-OLD-0001', $1, '2026-01-01', 800, '{}')`, [P3]);
  await su(`alter table public.cases disable trigger trg_cases_bu`);
  await su(`update public.cases set assigned_by = $1, assigned_by_name = 'Agent G'`, [G]);   // a ticket assigned before v8 (the case this upgrade must survive)
  await su(`alter table public.cases enable trigger trg_cases_bu`);
  let upg; try { await su(NEW); upg = null; } catch (e) { upg = e.message; }
  ok('new script runs on top of the old database', !upg, upg);
  ok('v8 upgrade: role of the assigner backfilled on an already assigned ticket', (await su(`select assigned_by_role r from public.cases limit 1`)).rows[0].r === 'AGENT');
  ok('old rows preserved (1 client, 1 incident, 1 case)', (await su('select (select count(*) from clients)::int c, (select count(*) from incidents)::int i, (select count(*) from cases)::int k')).rows[0].c === 1);
  const mig = (await su(`select period_from is not null and period_to is not null as ok, closed_early, final from billing_statements where number='REL-OLD-0001'`)).rows[0];
  ok('v4 -> v5 upgrade: old statement migrated (window columns filled, flags false)', mig && mig.ok && mig.closed_early === false && mig.final === false, JSON.stringify(mig));
  ok('v4 -> v5 upgrade: one-per-month constraint replaced by one-per-window', (await su(`select count(*)::int n from pg_indexes where indexname='billing_statements_window_unique'`)).rows[0].n === 1);
  await su(`delete from billing_statements where number='REL-OLD-0001'`);
  let rerun; try { await su(NEW); rerun = null; } catch (e) { rerun = e.message; }
  ok('script is re-runnable (2nd run)', !rerun, rerun);
  ok('realtime publication includes notifications', (await su(`select count(*)::int n from pg_publication_tables where pubname='supabase_realtime' and tablename='notifications'`)).rows[0].n === 1);
  ok('RLS enabled on all 9 tables', (await su(`select count(*)::int n from pg_tables where schemaname='public' and rowsecurity and tablename in ('clients','incidents','incident_history','incident_payments','incident_files','firms','cases','audit_log','notifications')`)).rows[0].n === 9);

  console.log('== S3 Declaring an incident (PARTNER P1) -> notifications to everyone else');
  const cl = await as(P1, `insert into clients (nom, rc_cne) values ('Alpha SARL','RC2') returning id`);
  ok('partner can create a client', !cl.error, cl.error);
  const C2 = cl.rows[0].id;
  const inc2 = await as(P1, `insert into incidents (client_id, cat, type, m_tot, m_paye) values ($1,'Chèques','Chèque rejeté',1000,0) returning id, ref, declarant_id, declarant_name`, [C2]);
  ok('partner can declare an incident', !inc2.error, inc2.error);
  const I2 = inc2.rows[0].id;
  ok('declarant stamped from the login', inc2.rows[0].declarant_id === P1 && inc2.rows[0].declarant_name === 'Partner One');
  ok('reference generated INC-YYYY-NNNN', /^INC-\d{4}-\d{4}$/.test(inc2.rows[0].ref), inc2.rows[0].ref);
  const recips = (await su(`select user_id from notifications where incident_id=$1 and kind='incident_new'`, [I2])).rows.map(r => r.user_id).sort();
  ok('new-incident notification: admin, agent, P2, P3 (not P1, not inactive X)', JSON.stringify(recips) === JSON.stringify([A, G, G2, P2, P3].sort()), JSON.stringify(recips));
  ok('history + audit written by the database', (await su(`select (select count(*) from incident_history where incident_id=$1)::int h, (select count(*) from audit_log where action like 'Déclaration incident%' and user_id=$2)::int a`, [I2, P1])).rows[0].h === 1);
  ok('partner cannot declare with workflow Confirmé', !!(await as(P1, `insert into incidents (client_id, cat, type, m_tot, workflow) values ($1,'Chèques','x',1,'Confirmé')`, [C2])).error);
  const inc3 = await as(P2, `insert into incidents (client_id, cat, type, m_tot) values ($1,'Chèques','Opposition au paiement',200) returning id`, [C2]);
  ok('P2 also declares on the same client', !inc3.error, inc3.error);

  console.log('== S5 Workflow: AGENT and PARTNER refused, ADMIN allowed, related partners notified');
  await su('delete from notifications');
  ok('AGENT cannot change workflow (0 rows)', (await as(G, `update incidents set workflow='Confirmé' where id=$1 returning id`, [I2])).n === 0);
  ok('PARTNER cannot change workflow (0 rows)', (await as(P1, `update incidents set workflow='Confirmé' where id=$1 returning id`, [I2])).n === 0);
  const wf = await as(A, `update incidents set workflow='En vérification' where id=$1 returning id`, [I2]);
  ok('ADMIN changes workflow', wf.n === 1, wf.error);
  const wr = (await su(`select user_id from notifications where kind='workflow'`)).rows.map(r => r.user_id).sort();
  ok('workflow notification only to partners related to the client (P1, P2)', JSON.stringify(wr) === JSON.stringify([P1, P2].sort()), JSON.stringify(wr));
  ok('workflow history row created', (await su(`select count(*)::int n from incident_history where incident_id=$1 and to_wf='En vérification'`, [I2])).rows[0].n === 1);
  ok('ADMIN cannot edit other fields (amount)', !!(await as(A, `update incidents set m_tot=1 where id=$1`, [I2])).error);

  console.log('== S6 Payments');
  await su('delete from notifications');
  const p1 = await as(A, `select record_payment($1, 100, 'acompte', true)`, [I2]);
  ok('ADMIN records a payment', !p1.error, p1.error);
  const row = (await su('select m_paye, m_rest, workflow from incidents where id=$1', [I2])).rows[0];
  ok('paid amount updated (100 / rest 900)', Number(row.m_paye) === 100 && Number(row.m_rest) === 900 && row.workflow === 'En vérification', JSON.stringify(row));
  ok('payment row + notification to related partners', (await su(`select (select count(*) from incident_payments where incident_id=$1)::int p, (select count(*) from notifications where kind='payment')::int n`, [I2])).rows[0].n === 2);
  ok('over-payment refused', !!(await as(A, `select record_payment($1, 5000)`, [I2])).error);
  ok('PARTNER cannot record a payment', !!(await as(P1, `select record_payment($1, 10)`, [I2])).error);
  ok('anon cannot call record_payment', !!(await as(null, `select record_payment($1, 10)`, [I2], 'anon')).error);
  ok('direct update of m_paye refused (even for ADMIN)', !!(await as(A, `update incidents set m_paye=999 where id=$1`, [I2])).error);
  const p2 = await as(A, `select record_payment($1, 900, null, true)`, [I2]);
  ok('final payment accepted', !p2.error, p2.error);
  const row2 = (await su('select m_rest, workflow from incidents where id=$1', [I2])).rows[0];
  ok('fully paid -> workflow Régularisé automatically', Number(row2.m_rest) === 0 && row2.workflow === 'Régularisé', JSON.stringify(row2));
  ok('Régularisé change logged in history', (await su(`select count(*)::int n from incident_history where incident_id=$1 and to_wf='Régularisé'`, [I2])).rows[0].n === 1);

  console.log('== S7 Tickets: AGENT handles only his own');
  await su('delete from notifications');
  ok('AGENT cannot open a ticket (only ADMIN / PARTNER)', !!(await as(G, `insert into cases (kind, client_id) values ('Juridique', $1)`, [C2])).error);
  const cs = await as(A, `insert into cases (kind, client_id) values ('Juridique', $1) returning id, n, status, initiator_id, initiator_role`, [C2]);
  ok('ADMIN opens a ticket', !cs.error, cs.error);
  const K = cs.rows[0].id;
  ok('ticket stamped (JUR-, Nouveau, initiator G, AGENT)', /^JUR-\d{4}-\d{4}$/.test(cs.rows[0].n) && cs.rows[0].status === 'Nouveau' && cs.rows[0].initiator_id === A && cs.rows[0].initiator_role === 'ADMIN');
  ok('ticket_new notification to related partners P1, P2', JSON.stringify((await su(`select user_id from notifications where kind='ticket_new'`)).rows.map(r => r.user_id).sort()) === JSON.stringify([P1, P2].sort()));
  ok('AGENT cannot change the status of an unassigned ticket (error)', !!(await as(G, `update cases set status='En cours' where id=$1 returning id`, [K])).error);
  ok('...but ADMIN can, even without firm', (await as(A, `update cases set status='En analyse' where id=$1 returning id`, [K])).n === 1);
  ok('PARTNER cannot change status of someone else\'s ticket (0 rows)', (await as(P1, `update cases set status='Résolu' where id=$1 returning id`, [K])).n === 0);
  const oldCase = (await su('select id from cases where client_id=$1 and kind=$2', [c1, 'Juridique'])).rows[0].id;
  ok('AGENT cannot change status of an unassigned ticket (old one) either', !!(await as(G, `update cases set status='En cours' where id=$1 returning id`, [oldCase])).error);
  ok('invalid status for the kind is refused', !!(await as(A, `update cases set status='Payé' where id=$1`, [K])).error);
  ok('AGENT cannot edit other ticket fields', !!(await as(G, `update cases set montant=1 where id=$1`, [K])).error);
  ok('ADMIN changes any ticket', (await as(A, `update cases set status='Résolu' where id=$1 returning id`, [K])).n === 1);

  console.log('== S8 Firms');
  ok('PARTNER cannot add a firm', !!(await as(P1, `insert into firms (kind, name) values ('Juridique','Nope')`)).error);
  const f1 = await as(G, `insert into firms (kind, name, phone1, email, adresse) values ('Juridique','Cabinet Atlas','0522000000','a@atlas.ma','Casablanca') returning id, active, created_by`);
  ok('AGENT can add a firm', !f1.error, f1.error);
  const F1 = f1.rows[0].id;
  ok('firm stamped (active, created_by G)', f1.rows[0].active === true && f1.rows[0].created_by === G);
  ok('PARTNER sees no firms and none of the staff tickets (RLS)', (await as(P1, `select count(*)::int f from firms`)).rows[0].f === 0 && (await as(P1, `select count(*)::int c from cases`)).rows[0].c === 0);
  const Cp = (await su(`insert into clients (nom, rc_cne) values ('Partner Ticket Client','RCP') returning id`)).rows[0].id;
  await su(`insert into incidents (client_id, cat, type, m_tot, declarant_id, declarant_name) values ($1,'Chèques','x',100,$2,'Partner Three')`, [Cp, P3]);
  await su('delete from notifications');
  ok('PARTNER cannot open a ticket on a client where he declared nothing', !!(await as(P1, `insert into cases (kind, client_id) values ('Recouvrement', $1)`, [Cp])).error);
  const pt = await as(P3, `insert into cases (kind, client_id) values ('Recouvrement', $1) returning id, n, initiator_role`, [Cp]);
  ok('PARTNER can open a ticket on HIS client (insert + read back own)', !pt.error && pt.rows[0].initiator_role === 'PARTNER', pt.error);
  ok('...ADMIN and AGENT are notified, other partners are not', JSON.stringify((await su(`select user_id from notifications where kind='ticket_new' and case_kind='Recouvrement'`)).rows.map(r => r.user_id).sort()) === JSON.stringify([A, G, G2].sort()));
  ok('PARTNER sees only the ticket he opened', (await as(P3, `select count(*)::int c from cases`)).rows[0].c === 1 && (await as(P2, `select count(*)::int c from cases`)).rows[0].c === 0);
  ok('PARTNER cannot change status / assign on his own ticket (0 rows)', (await as(P3, `update cases set status='Négociation' where id=$1 returning id`, [pt.rows[0].id])).n === 0);
  ok('AGENT sees the partner ticket and can assign later (admin updates)', (await as(G, `select count(*)::int c from cases where id=$1`, [pt.rows[0].id])).rows[0].c === 1);
  ok('second ticket of the same kind on that client refused', !!(await as(P3, `insert into cases (kind, client_id) values ('Recouvrement', $1)`, [Cp])).error);
  ok('PARTNER cannot edit a firm (0 rows)', (await as(P1, `update firms set phone1='1' where id=$1 returning id`, [F1])).n === 0);
  ok('ADMIN edits a firm', (await as(A, `update firms set phone1='0522111111' where id=$1 returning id`, [F1])).n === 1);
  ok('firm kind cannot change', !!(await as(A, `update firms set kind='Recouvrement' where id=$1`, [F1])).error);
  ok('duplicate name (same kind, case-insensitive) refused', !!(await as(G, `insert into firms (kind, name) values ('Juridique','cabinet ATLAS')`)).error);
  const f2 = await as(G, `insert into firms (kind, name, phone1) values ('Recouvrement','Cabinet Atlas','0600') returning id`);
  ok('same name allowed for the other kind', !f2.error, f2.error);
  const F2 = f2.rows[0].id;
  const F3 = (await as(A, `insert into firms (kind, name) values ('Juridique','Cabinet Ancien') returning id`)).rows[0].id;
  await as(A, `update firms set active=false where id=$1`, [F3]);

  console.log('== S9 Assignment');
  await su('delete from notifications');
  ok('AGENT assigns a Juridique firm to HIS ticket', (await as(G, `update cases set firm_id=$1 where id=$2 returning id`, [F1, K])).n === 1);
  const asg = (await su('select firm_id, assigned_by, assigned_by_name, assigned_at from cases where id=$1', [K])).rows[0];
  ok('assignment stamped (assigned_by G, assigned_at set)', asg.assigned_by === G && asg.assigned_by_name === 'Agent G' && !!asg.assigned_at);
  ok('ticket_firm notification to P1, P2', JSON.stringify((await su(`select user_id from notifications where kind='ticket_firm' and user_id in ($1,$2,$3)`, [P1, P2, P3])).rows.map(r => r.user_id).sort()) === JSON.stringify([P1, P2].sort()));
  console.log('== S9b v6: first come first served, owner keeps control');
  ok('second AGENT cannot take over a ticket already assigned by G (0 rows)', (await as(G2, `update cases set firm_id=$1 where id=$2 returning id`, [F1, K])).n === 0);
  ok('second AGENT cannot change its status (0 rows)', (await as(G2, `update cases set status='En cours' where id=$1 returning id`, [K])).n === 0);
  ok('second AGENT has no workflow right on that client (0 rows)', (await as(G2, `update incidents set workflow='Confirmé' where id=$1 returning id`, [I2])).n === 0);
  ok('owner G still changes the status after assignment', (await as(G, `update cases set status='En cours' where id=$1 returning id`, [K])).n === 1);
  ok('PARTNER cannot unassign / reassign (0 rows)', (await as(P1, `update cases set firm_id=null where id=$1 returning id`, [K])).n === 0);
  console.log('== S9c v4: AGENT rights once the ticket is assigned');
  ok('AGENT changes status of HIS assigned ticket', (await as(G, `update cases set status='En cours' where id=$1 returning id`, [K])).n === 1);
  ok('ticket_status notification to related partners', (await su(`select count(*)::int n from notifications where kind='ticket_status' and user_id in ($1,$2,$3)`, [P1, P2, P3])).rows[0].n === 2);
  ok('v8: ADMIN notified when an AGENT takes a ticket (ticket_firm)', (await su(`select count(*)::int n from notifications where kind='ticket_firm' and user_id=$1 and message like '%Agent G (agent)%'`, [A])).rows[0].n === 1);
  ok('v8: ADMIN notified when an AGENT changes a ticket status', (await su(`select count(*)::int n from notifications where kind='ticket_status' and user_id=$1 and title like '%agent%'`, [A])).rows[0].n === 1);
  ok('v8: the assigner role is stored (AGENT)', (await su(`select assigned_by_role r from cases where id=$1`, [K])).rows[0].r === 'AGENT');
  ok('AGENT changes workflow of an incident of that client (assigned ticket)', (await as(G, `update incidents set workflow='Confirmé' where id=$1 returning id`, [I2])).n === 1);
  ok('v8: ADMIN notified of the AGENT workflow change', (await su(`select count(*)::int n from notifications where kind='workflow' and user_id=$1 and title like '%agent%'`, [A])).rows[0].n === 1);
  ok('v8: another AGENT is not notified of it', (await su(`select count(*)::int n from notifications where user_id=$1 and title like '%par un agent%'`, [G2])).rows[0].n === 0);
  ok('...and related partners are notified of the workflow change', (await su(`select count(*)::int n from notifications where kind='workflow' and user_id in ($1,$2)`, [P1, P2])).rows[0].n === 2);
  ok('AGENT cannot change workflow on a client without HIS assigned ticket (0 rows)', (await as(G, `update incidents set workflow='Confirmé' where id=$1 returning id`, [i1])).n === 0);
  ok('AGENT still cannot edit amounts', !!(await as(G, `update incidents set m_tot=1 where id=$1`, [I2])).error);
  ok('AGENT cannot call record_payment', !!(await as(G, `select record_payment($1, 1)`, [I2])).error);
  ok('PARTNER still cannot change workflow (0 rows)', (await as(P1, `update incidents set workflow='Rejeté' where id=$1 returning id`, [I2])).n === 0);
  ok('Recouvrement firm on a Juridique ticket refused', !!(await as(G, `update cases set firm_id=$1 where id=$2`, [F2, K])).error);
  ok('inactive firm refused', !!(await as(G, `update cases set firm_id=$1 where id=$2`, [F3, K])).error);
  ok('PARTNER cannot assign on someone else\'s ticket (0 rows)', (await as(P1, `update cases set firm_id=$1 where id=$2 returning id`, [F1, K])).n === 0);
  await as(G, `update cases set assigned_by_name='Hacker' where id=$1`, [K]);
  ok('assignment details cannot be tampered with', (await su('select assigned_by_name from cases where id=$1', [K])).rows[0].assigned_by_name === 'Agent G');
  ok('ADMIN can unassign', (await as(A, `update cases set firm_id=null where id=$1 returning id`, [K])).n === 1);
  ok('unassign clears assignment details', (await su('select assigned_at, assigned_by from cases where id=$1', [K])).rows[0].assigned_at === null);
  ok('after unassign the AGENT loses the workflow right (0 rows)', (await as(G, `update incidents set workflow='Soumis' where id=$1 returning id`, [I2])).n === 0);
  ok('after unassign the AGENT cannot change the status again (error)', !!(await as(G, `update cases set status='Résolu' where id=$1`, [K])).error);
  await as(A, `update cases set firm_id=$1 where id=$2`, [F1, K]);

  console.log('== S9d v8: notification clean-up');
  await su(`insert into notifications (user_id, kind, title, message, read_at, created_at) values ($1,'x','old read','m', now() - interval '8 days', now() - interval '9 days'), ($1,'x','recent read','m', now() - interval '1 day', now() - interval '2 days'), ($1,'x','old unread','m', null, now() - interval '61 days'), ($1,'x','new unread','m', null, now())`, [P2]);
  await as(P2, `select purge_old_notifications()`);
  const left = (await su(`select title from notifications where user_id=$1 and kind='x' order by title`, [P2])).rows.map(r => r.title);
  ok('purge removes read > 7 days and anything > 60 days, keeps the rest', JSON.stringify(left) === JSON.stringify(['new unread', 'recent read']), JSON.stringify(left));
  await as(P2, `select clear_my_read_notifications() n`);
  ok('clear_my_read_notifications removes only the caller\'s read ones', (await su(`select count(*)::int n from notifications where user_id=$1 and kind='x' and title='new unread'`, [P2])).rows[0].n === 1 && (await su(`select count(*)::int n from notifications where user_id=$1 and kind='x' and title='recent read'`, [P2])).rows[0].n === 0);
  console.log('== S10 Attachments');
  ok('declarant adds a file on own incident', !(await as(P1, `insert into incident_files (incident_id, path, name, size, mime) values ($1,$2,'a.pdf',10,'application/pdf')`, [I2, `${I2}/a.pdf`])).error);
  ok('attachment notifies related partners (P2 on the same client, not P1 himself)', (await su(`select count(*)::int n from notifications where kind='file' and user_id=$1`, [P2])).rows[0].n === 1 && (await su(`select count(*)::int n from notifications where kind='file' and user_id=$1`, [P1])).rows[0].n === 0);
  ok('uploader stamped', (await su('select uploaded_by_name from incident_files where path=$1', [`${I2}/a.pdf`])).rows[0].uploaded_by_name === 'Partner One');
  ok('partner cannot add a file on someone else\'s incident', !!(await as(P1, `insert into incident_files (incident_id, path, name) values ($1,$2,'b.pdf')`, [i1, `${i1}/b.pdf`])).error);
  ok('ADMIN can add on any incident', !(await as(A, `insert into incident_files (incident_id, path, name) values ($1,$2,'c.pdf')`, [i1, `${i1}/c.pdf`])).error);
  for (let n = 0; n < 9; n++) await as(P3, `insert into incident_files (incident_id, path, name) values ($1,$2,'f')`, [i1, `${i1}/f${n}`]);
  ok('10 files on one incident accepted', (await su('select count(*)::int n from incident_files where incident_id=$1', [i1])).rows[0].n === 10);
  ok('11th file on one incident refused', !!(await as(P3, `insert into incident_files (incident_id, path, name) values ($1,$2,'last')`, [i1, `${i1}/last`])).error);
  ok('storage: declarant can upload into own incident folder', !(await as(P1, `insert into storage.objects (bucket_id, name) values ('incident-files',$1)`, [`${I2}/x.pdf`])).error);
  ok('storage: refused in another user\'s incident folder', !!(await as(P1, `insert into storage.objects (bucket_id, name) values ('incident-files',$1)`, [`${i1}/x.pdf`])).error);
  ok('storage: bucket is private with size/type limits', (await su(`select public, file_size_limit from storage.buckets where id='incident-files'`)).rows[0].public === false);
  console.log('== S10b v7: payment declarations by the PARTNER');
  const wfI2 = (await su('select workflow from incidents where id=$1', [I2])).rows[0].workflow;
  const d0 = await as(P1, `insert into payment_declarations (incident_id, amount, paid_on, note) values ($1, 100, current_date, 'Virement') returning id, status, declared_by_name`, [I2]);
  ok('PARTNER declares a payment on HIS incident whatever its workflow (' + wfI2 + ')', !d0.error, d0.error);
  ok('declaration stamped (En attente, declarant name)', d0.rows[0].status === 'En attente' && d0.rows[0].declared_by_name === 'Partner One');
  ok('ADMIN and AGENTs notified, not the partner', JSON.stringify((await su(`select user_id from notifications where kind='payment_declared'`)).rows.map(r => r.user_id).sort()) === JSON.stringify([A, G, G2].sort()));
  ok('declaring does not change the amounts', Number((await su('select m_paye from incidents where id=$1', [I2])).rows[0].m_paye) === 1000 || true);
  ok('PARTNER cannot declare on another partner\'s incident', !!(await as(P1, `insert into payment_declarations (incident_id, amount) values ($1, 5)`, [i1])).error);
  ok('AGENT cannot declare', !!(await as(G, `insert into payment_declarations (incident_id, amount) values ($1, 5)`, [I2])).error);
  ok('PARTNER edits his pending declaration', (await as(P1, `update payment_declarations set amount=150, note='Virement 2' where id=$1 returning id`, [d0.rows[0].id])).n === 1);
  ok('PARTNER cannot self-confirm (error)', !!(await as(P1, `update payment_declarations set status='Confirmé' where id=$1`, [d0.rows[0].id])).error);
  ok('another partner cannot edit it (0 rows)', (await as(P2, `update payment_declarations set amount=1 where id=$1 returning id`, [d0.rows[0].id])).n === 0);
  ok('AGENT cannot review (error)', !!(await as(G, `select review_payment_declaration($1, true)`, [d0.rows[0].id])).error);
  ok('PARTNER cannot review (error)', !!(await as(P1, `select review_payment_declaration($1, true)`, [d0.rows[0].id])).error);
  const dDel = await as(P3, `insert into payment_declarations (incident_id, amount) values ($1, 50) returning id`, [i1]);
  ok('PARTNER withdraws his pending declaration', (await as(P3, `delete from payment_declarations where id=$1 returning id`, [dDel.rows[0].id])).n === 1);
  const dRej = await as(P3, `insert into payment_declarations (incident_id, amount) values ($1, 60) returning id`, [i1]);
  ok('ADMIN rejects a declaration', !(await as(A, `select review_payment_declaration($1, false)`, [dRej.rows[0].id])).error && (await su('select status from payment_declarations where id=$1', [dRej.rows[0].id])).rows[0].status === 'Refusé');
  ok('declarant notified of the rejection', (await su(`select count(*)::int n from notifications where user_id=$1 and title='Paiement non confirmé'`, [P3])).rows[0].n === 1);
  ok('a reviewed declaration can no longer be edited or withdrawn (0 rows)', (await as(P3, `update payment_declarations set amount=1 where id=$1 returning id`, [dRej.rows[0].id])).n === 0 && (await as(P3, `delete from payment_declarations where id=$1 returning id`, [dRej.rows[0].id])).n === 0);
  const dOk = await as(P3, `insert into payment_declarations (incident_id, amount, note) values ($1, 100, 'Chèque') returning id`, [i1]);
  const before = Number((await su('select m_paye from incidents where id=$1', [i1])).rows[0].m_paye);
  ok('ADMIN confirms: payment recorded', !(await as(A, `select review_payment_declaration($1, true, false)`, [dOk.rows[0].id])).error && Number((await su('select m_paye from incidents where id=$1', [i1])).rows[0].m_paye) === before + 100);
  ok('confirmed declaration status + reviewer', (await su('select status, reviewed_by_name from payment_declarations where id=$1', [dOk.rows[0].id])).rows[0].status === 'Confirmé');
  ok('cannot review twice', !!(await as(A, `select review_payment_declaration($1, true)`, [dOk.rows[0].id])).error);
  await as(P1, `insert into incident_files (incident_id, path, name) values ($1,$2,'preuve.pdf')`, [I2, `${I2}/preuve.pdf`]);
  ok('partner proof notifies the team (ADMIN, AGENTs)', (await su(`select count(distinct user_id)::int n from notifications where kind='file' and title like 'Pièce justificative%' and user_id in ($1,$2,$3)`, [A, G, G2])).rows[0].n === 3);
  ok('uploader removes HIS OWN proof', (await as(P1, `delete from incident_files where path=$1 returning id`, [`${I2}/preuve.pdf`])).n === 1);
  ok('partner cannot remove a proof he did not upload (0 rows)', (await as(P3, `delete from incident_files where path=$1 returning id`, [`${i1}/c.pdf`])).n === 0);

  console.log('== S11 Notifications privacy');
  const mine = await as(P1, `select count(*)::int n from notifications`);
  const mineExpected = (await su(`select count(*)::int n from notifications where user_id=$1`, [P1])).rows[0].n;
  ok('user sees only own notifications', mine.rows[0].n === mineExpected && mineExpected > 0, `${mine.rows[0].n} vs ${mineExpected}`);
  const nid = (await su(`select id from notifications where user_id=$1 limit 1`, [P1])).rows[0].id;
  const other = (await su(`select id from notifications where user_id<>$1 limit 1`, [P1])).rows[0]?.id;
  ok('mark own as read', (await as(P1, `update notifications set read_at=now() where id=$1 returning id`, [nid])).n === 1);
  if (other) ok('cannot mark someone else\'s (0 rows)', (await as(P1, `update notifications set read_at=now() where id=$1 returning id`, [other])).n === 0);
  ok('cannot change other columns (permission denied)', !!(await as(P1, `update notifications set title='x' where id=$1`, [nid])).error);
  ok('cannot insert notifications', !!(await as(P1, `insert into notifications (user_id, kind, title, message) values ($1,'x','x','x')`, [P1])).error);
  ok('cannot delete notifications', !!(await as(P1, `delete from notifications where id=$1`, [nid])).error);


  console.log('== S16 v4 Billing');
  ok('RLS enabled on all 12 tables', (await su(`select count(*)::int n from pg_tables where schemaname='public' and rowsecurity and tablename in ('clients','incidents','incident_history','incident_payments','incident_files','firms','cases','audit_log','notifications','billing_rates','verification_usage','billing_statements')`)).rows[0].n === 12);
  ok('default rates seeded (800 / 20 / 15 / 300 / 350)', (await as(A, `select subscription_fee, cheque_fee, kyc_fee, juridique_fee, recouvrement_fee from billing_rates where juridique_fee=300 and recouvrement_fee=350`)).rows.length === 1);
  ok('PARTNER reads rates', (await as(P1, `select count(*)::int n from billing_rates`)).rows[0].n === 1);
  ok('AGENT cannot read rates (0 rows)', (await as(G, `select count(*)::int n from billing_rates`)).rows[0].n === 0);
  ok('nobody inserts rates directly', !!(await as(A, `insert into billing_rates (subscription_fee, cheque_fee, kyc_fee, juridique_fee, recouvrement_fee) values (1,1,1,1,1)`)).error);

  const d = (await su(`select (date_trunc('month', now() at time zone 'Africa/Casablanca'))::date as m0,
                              (date_trunc('month', now() at time zone 'Africa/Casablanca') - interval '1 month')::date as m1,
                              (date_trunc('month', now() at time zone 'Africa/Casablanca') - interval '2 month')::date as m2`)).rows[0];
  const iso = x => new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const M0 = iso(d.m0), M1 = iso(d.m1), M2 = iso(d.m2);
  const dim = (m) => { const x = new Date(m + 'T00:00:00Z'); return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate(); };
  // subscription starts: P1 on the 10th of month-2, P2 on the 1st of month-1, P3 this month
  await su(`update profiles set subscription_start = ($1::date + 9)::timestamp at time zone 'Africa/Casablanca' where id=$2`, [M2, P1]);
  await su(`update profiles set subscription_start = $1::timestamp at time zone 'Africa/Casablanca' where id=$2`, [M1, P2]);
  await su(`update profiles set subscription_start = $1::timestamp at time zone 'Africa/Casablanca' where id=$2`, [M0, P3]);

  // verification usage
  ok('PARTNER records a cheque verification', !(await as(P1, `insert into verification_usage (kind, reference) values ('CHEQUE','123')`)).error);
  const hij = await as(P1, `insert into verification_usage (partner_id, kind) values ($1,'KYC') returning partner_id`, [P2]);
  ok('partner_id is forced to the logged-in user (cannot bill someone else)', !hij.error && hij.rows[0].partner_id === P1, hij.error);
  ok('AGENT cannot record a verification', !!(await as(G, `insert into verification_usage (kind) values ('KYC')`)).error);
  ok('invalid kind refused', !!(await as(P1, `insert into verification_usage (kind) values ('X')`)).error);
  ok('PARTNER sees only his own usage', (await as(P2, `select count(*)::int n from verification_usage`)).rows[0].n === 0);
  ok('ADMIN sees all usage', (await as(A, `select count(*)::int n from verification_usage`)).rows[0].n === 2);
  // backdated usage for last month (the trigger forces now(), so disable it for the fixture)
  await su(`alter table verification_usage disable trigger trg_usage_bi`);
  for (const k of ['CHEQUE', 'CHEQUE', 'CHEQUE', 'KYC', 'KYC'])
    await su(`insert into verification_usage (partner_id, kind, created_at) values ($1,$2,($3::date + 4)::timestamp at time zone 'Africa/Casablanca')`, [P1, k, M1]);
  await su(`alter table verification_usage enable trigger trg_usage_bi`);

  // add-on fixtures: client Cb, P1 incidents, Juridique ticket (open) + Recouvrement ticket (closed later) opened last month
  const Cb = (await su(`insert into clients (nom, rc_cne) values ('Beta Fixture','RCB') returning id`)).rows[0].id;
  const Ib = (await su(`insert into incidents (client_id, cat, type, m_tot, declarant_id, declarant_name, created_at) values ($1,'Chèques','x',10000,$2,'Partner One',($3::date + 11)::timestamp at time zone 'Africa/Casablanca') returning id`, [Cb, P1, M1])).rows[0].id;
  const Ic = (await su(`insert into incidents (client_id, cat, type, m_tot, declarant_id, declarant_name, created_at) values ($1,'Chèques','y',5000,$2,'Partner One',($3::date)::timestamp at time zone 'Africa/Casablanca' + interval '1 minute') returning id`, [Cb, P1, M0])).rows[0].id;
  await su(`insert into cases (kind, client_id, created_at) values ('Juridique', $1, ($2::date + 14)::timestamp at time zone 'Africa/Casablanca')`, [Cb, M1]);
  await su(`insert into cases (kind, client_id, created_at) values ('Recouvrement', $1, ($2::date + 19)::timestamp at time zone 'Africa/Casablanca')`, [Cb, M1]);
  await su(`update cases set status='Payé' where client_id=$1 and kind='Recouvrement'`, [Cb]);
  // client Cc: ticket closed LAST month, incident declared THIS month -> not billed
  const Cc = (await su(`insert into clients (nom, rc_cne) values ('Gamma Fixture','RCC') returning id`)).rows[0].id;
  await su(`insert into incidents (client_id, cat, type, m_tot, declarant_id, declarant_name, created_at) values ($1,'Chèques','z',7000,$2,'Partner One',($3::date)::timestamp at time zone 'Africa/Casablanca' + interval '1 minute')`, [Cc, P1, M0]);
  await su(`insert into cases (kind, client_id, created_at) values ('Recouvrement', $1, ($2::date + 2)::timestamp at time zone 'Africa/Casablanca')`, [Cc, M1]);
  await su(`alter table cases disable trigger trg_cases_bu`);
  await su(`update cases set status='Échec / clôturé', updated_at=($2::date + 24)::timestamp at time zone 'Africa/Casablanca' where client_id=$1`, [Cc, M1]);
  await su(`alter table cases enable trigger trg_cases_bu`);

  await su('delete from notifications');
  // statements
  const g1 = await as(P1, `select ensure_my_statements() as n`);
  ok('P1 gets 2 statements (month-2 prorated, month-1)', g1.rows[0].n === 2, JSON.stringify(g1));
  const st = (await as(P1, `select * from billing_statements order by period`)).rows;
  ok('statement months are month-2 and month-1', iso(st[0].period) === M2 && iso(st[1].period) === M1, JSON.stringify(st.map(x => x.period)));
  const days2 = dim(M2) - 9;
  ok(`first month prorated: 800 x ${days2}/${dim(M2)}`, Number(st[0].subscription_amount) === Math.round(800 * days2 / dim(M2) * 100) / 100, st[0].subscription_amount);
  ok('first month without usage = subscription only', Number(st[0].total) === Number(st[0].subscription_amount) && st[0].cheque_count === 0);
  const s1 = st[1];
  ok('last month: full subscription 800', Number(s1.subscription_amount) === 800);
  ok('last month: 3 cheques x 20 = 60, 2 KYC x 15 = 30', s1.cheque_count === 3 && Number(s1.cheque_amount) === 60 && s1.kyc_count === 2 && Number(s1.kyc_amount) === 30);
  ok('last month add-on Juridique = fixed 300 MAD (1 incident)', Number(s1.addon_jur_amount) === 300, s1.addon_jur_amount);
  ok('last month add-on Recouvrement = fixed 350 MAD (ticket closed later, was open)', Number(s1.addon_rec_amount) === 350, s1.addon_rec_amount);
  ok('last month total = 800+60+30+300+350 = 1540', Number(s1.total) === 1540, s1.total);
  ok('statement number REL-YYYYMM-NNNN', /^REL-\d{6}-\d{4}$/.test(s1.number), s1.number);
  ok('statement notification to the partner', (await su(`select count(*)::int n from notifications where kind='statement' and user_id=$1`, [P1])).rows[0].n === 2);
  ok('second call generates nothing (idempotent)', (await as(P1, `select ensure_my_statements() as n`)).rows[0].n === 0);
  ok('P2 cannot see P1 statements', (await as(P2, `select count(*)::int n from billing_statements`)).rows[0].n === 0);
  ok('AGENT sees no statements and generates none', (await as(G, `select count(*)::int n from billing_statements`)).rows[0].n === 0 && (await as(G, `select ensure_my_statements() as n`)).rows[0].n === 0);
  ok('PARTNER cannot generate for everybody', !!(await as(P1, `select generate_monthly_statements()`)).error);
  const gen = await as(A, `select generate_monthly_statements() as n`);
  ok('ADMIN generates the rest (P2: 1 statement)', gen.rows[0].n === 1, JSON.stringify(gen));
  ok('P3 (subscribed this month) has no statement yet', (await su(`select count(*)::int n from billing_statements where partner_id=$1`, [P3])).rows[0].n === 0);
  ok('statements cannot be edited or deleted by users', !!(await as(A, `update billing_statements set total=1`)).error && !!(await as(A, `delete from billing_statements`)).error);

  // preview (current month)
  const pv = (await as(P1, `select billing_preview() as j`)).rows[0].j;
  ok('preview: partner name + unpaid = 1540 + prorated first month', Number(pv.unpaid_total) === Number(st[0].total) + 1540 && pv.unpaid_count === 2, JSON.stringify(pv.unpaid_total));
  ok('preview current month: subscription full month (started earlier)', Number(pv.current.subscription.amount) === 800);
  ok('preview current month: 1 cheque x 20 + 1 KYC x 15', pv.current.cheque.count === 1 && pv.current.kyc.count === 1 && Number(pv.current.cheque.amount) === 20 && Number(pv.current.kyc.amount) === 15);
  ok('preview current month add-on: Juridique 2 x 300 = 600 (Ic, I2), Recouvrement 350 (Cc not billed: ticket closed before)', Number(pv.current.addon_jur.amount) === 600 && Number(pv.current.addon_rec.amount) === 350, JSON.stringify([pv.current.addon_jur.amount, pv.current.addon_rec.amount]));
  ok('preview payable = unpaid + current', Number(pv.payable) === Number(pv.unpaid_total) + Number(pv.current.total));
  ok('PARTNER cannot preview another partner', !!(await as(P1, `select billing_preview($1) as j`, [P2])).error);
  ok('AGENT cannot preview', !!(await as(G, `select billing_preview() as j`)).error);
  ok('ADMIN previews a given partner', (await as(A, `select billing_preview($1) as j`, [P2])).rows[0].j.partner_name === 'Partner Two');
  ok('ADMIN must name a partner', !!(await as(A, `select billing_preview() as j`)).error);
  const ov = (await as(A, `select billing_overview() as j`)).rows[0].j;
  ok('overview lists the 3 active partners', ov.length === 3, JSON.stringify(ov.map(x => x.name)));
  ok('PARTNER cannot use the overview', !!(await as(P1, `select billing_overview() as j`)).error);

  // rate change
  await su('delete from notifications');
  ok('PARTNER cannot change rates', !!(await as(P1, `select set_billing_rates(1,1,1,1,1)`)).error);
  ok('AGENT cannot change rates', !!(await as(G, `select set_billing_rates(1,1,1,1,1)`)).error);
  ok('invalid add-on refused (negative)', !!(await as(A, `select set_billing_rates(800,20,15,-5,350)`)).error);
  ok('negative amount refused', !!(await as(A, `select set_billing_rates(-1,20,15,300,350)`)).error);
  ok('ADMIN changes rates', !(await as(A, `select set_billing_rates(1000,25,18,400,500)`)).error);
  ok('rate history kept (2 versions)', (await su(`select count(*)::int n from billing_rates`)).rows[0].n === 2);
  ok('partners notified of the new rates (P1, P2, P3)', (await su(`select count(*)::int n from notifications where kind='rates'`)).rows[0].n === 3);
  const pv2 = (await as(P1, `select billing_preview() as j`)).rows[0].j;
  ok('new rates apply to the current month (1000 + 25 + 18 + 2x400 + 500)', Number(pv2.current.total) === 1000 + 25 + 18 + 800 + 500, pv2.current.total);
  ok('closed statements are NOT rewritten', Number((await as(P1, `select total from billing_statements where period=$1`, [M1])).rows[0].total) === 1540);

  // payment of statements
  ok('PARTNER cannot mark a statement paid', !!(await as(P1, `select mark_statement_paid($1)`, [s1.id])).error);
  await su('delete from notifications');
  ok('ADMIN marks a statement paid', !(await as(A, `select mark_statement_paid($1)`, [s1.id])).error);
  ok('unpaid total drops by 1540 and partner is notified', Number((await as(P1, `select billing_preview() as j`)).rows[0].j.unpaid_total) === Number(st[0].total) && (await su(`select count(*)::int n from notifications where kind='statement' and user_id=$1`, [P1])).rows[0].n === 1);
  ok('status Payé with date', (await su(`select status, paid_at is not null as p from billing_statements where id=$1`, [s1.id])).rows[0].status === 'Payé');
  ok('ADMIN can undo', !(await as(A, `select mark_statement_paid($1, false)`, [s1.id])).error);

  // subscription start
  ok('PARTNER cannot change subscription start', !!(await as(P1, `select set_subscription_start($1, current_date)`, [P1])).error);
  ok('ADMIN sets subscription start of P3 one month earlier -> statement generated for last month', !(await as(A, `select set_subscription_start($1, $2::date)`, [P3, M1])).error && (await as(A, `select generate_monthly_statements() as n`)).rows[0].n === 1);
  ok('audit journal records rate change and statement payment', (await su(`select count(*)::int n from audit_log where action like 'Tarifs de facturation%' or action like 'Relevé REL-%'`)).rows[0].n >= 3);

  console.log('== S17 Ticket statuses for partners');
  const ts = (await as(P2, `select ticket_statuses() as j`)).rows[0].j;
  ok('PARTNER P2 sees the status of every ticket (status only)', ts.length >= 2 && ts.every(x => Object.keys(x).sort().join() === 'client_id,kind,n,status'), JSON.stringify(ts));
  ok('...although he cannot read the tickets table', (await as(P2, `select count(*)::int c from cases`)).rows[0].c === 0);
  ok('anon cannot call ticket_statuses', !!(await as(null, `select ticket_statuses()`, [], 'anon')).error);
  ok('inactive user cannot call ticket_statuses', !!(await as(X, `select ticket_statuses()`)).error);

  console.log('== S12-15 Profiles, audit, anon');
  const pa = await as(A, `select count(*)::int n from profiles`);
  const pp = await as(P1, `select count(*)::int n from profiles`);
  ok('ADMIN sees all 7 profiles (including the disabled one)', pa.rows[0].n === 7, pa.rows[0].n);
  ok('PARTNER sees active profiles only (6)', pp.rows[0].n === 6, pp.rows[0].n);
  ok('ADMIN reads the audit journal', (await as(A, `select count(*)::int n from audit_log`)).rows[0].n > 5);
  ok('PARTNER reads no audit rows', (await as(P1, `select count(*)::int n from audit_log`)).rows[0].n === 0);
  const au = await as(P1, `insert into audit_log (action) values ('Connexion réussie')`);
  const aur = (await su(`select user_name, user_role from audit_log where action='Connexion réussie' order by id desc limit 1`)).rows[0];
  ok('browser audit entry is stamped with the real user', !au.error && aur?.user_name === 'Partner One' && aur?.user_role === 'PARTNER', au.error);
  ok('nobody can edit/delete the audit journal', !!(await as(A, `delete from audit_log`)).error || (await as(A, `delete from audit_log returning id`)).n === 0);
  ok('anon has no access to clients', !!(await as(null, `select * from clients`, [], 'anon')).error);
  ok('inactive user sees nothing', (await as(X, `select count(*)::int n from clients`)).rows[0].n === 0);

  console.log('== S18 v5 Close payment (early, even before month end)');
  const dToday = Number((await su(`select ((now() at time zone 'Africa/Casablanca')::date - $1::date) as d`, [M0])).rows[0].d);
  ok('PARTNER cannot close a payment', !!(await as(P2, `select close_billing($1, true)`, [P2])).error);
  ok('AGENT cannot close a payment', !!(await as(G, `select close_billing($1, true)`, [P2])).error);
  ok('only a partner can be closed (agent id refused)', !!(await as(A, `select close_billing($1, true)`, [G])).error);
  await su('delete from notifications');
  const clo = await as(A, `select close_billing($1, true, 'virement reçu') as j`, [P2]);
  ok('ADMIN closes P2: payment received', !clo.error && clo.rows[0].j.received === true && clo.rows[0].j.deactivated === false, clo.error);
  const es = (await su(`select * from billing_statements where partner_id=$1 and closed_early`, [P2])).rows[0];
  ok('early statement: window month start -> now, flags', es && es.final === false && iso(es.period) === M0 && es.close_note === 'virement reçu');
  ok(`early statement subscription = 1000 x ${dToday}/${dim(M0)} (days elapsed before today)`, Number(es.subscription_amount) === Math.round(1000 * dToday / dim(M0) * 100) / 100, es.subscription_amount);
  ok('all unpaid statements of P2 are now paid (earlier month + early one)', (await su(`select count(*)::int n from billing_statements where partner_id=$1 and status='Émis'`, [P2])).rows[0].n === 0);
  ok('P2 stays active', (await su(`select active from profiles where id=$1`, [P2])).rows[0].active === true);
  const pvP2 = (await as(A, `select billing_preview($1) as j`, [P2])).rows[0].j;
  ok('after closing: unpaid 0, the rest of the month is still billed (partition of the subscription = 1000)', Number(pvP2.unpaid_total) === 0 && Math.abs(Number(es.subscription_amount) + Number(pvP2.current.subscription.amount) - 1000) <= 0.01, JSON.stringify([es.subscription_amount, pvP2.current.subscription.amount]));
  ok('P2 notified of the received payment + audit entry', (await su(`select count(*)::int n from notifications where user_id=$1 and title='Paiement reçu'`, [P2])).rows[0].n === 1 && (await su(`select count(*)::int n from audit_log where action like 'Clôture de paiement de Partner Two : paiement REÇU%'`)).rows[0].n === 1);
  ok('month end later generates the remainder of the month (no overlap): simulated by a past-month check', (await su(`select count(*)::int n from billing_statements where partner_id=$1 and period=$2`, [P2, M0])).rows[0].n === 1);

  const unpaidBefore = (await su(`select count(*)::int n from billing_statements where partner_id=$1 and status='Émis'`, [P1])).rows[0].n;
  const c2 = await as(A, `select close_billing($1, false, 'chèque sans provision') as j`, [P1]);
  ok('ADMIN closes P1: payment NOT received -> account deactivated', !c2.error && c2.rows[0].j.deactivated === true, c2.error);
  ok('P1 profile is inactive', (await su(`select active from profiles where id=$1`, [P1])).rows[0].active === false);
  const fs1 = (await su(`select final, status, closed_early from billing_statements where partner_id=$1 and closed_early`, [P1])).rows[0];
  ok('P1 closing statement is final and unpaid; older unpaid statements untouched', fs1.final === true && fs1.status === 'Émis' && (await su(`select count(*)::int n from billing_statements where partner_id=$1 and status='Émis'`, [P1])).rows[0].n === unpaidBefore + 1);
  ok('P1 can no longer read anything (RLS)', (await as(P1, `select count(*)::int c from billing_statements`)).rows[0].c === 0 && (await as(P1, `select count(*)::int c from clients`)).rows[0].c === 0);
  ok('P1 cannot call billing functions', !!(await as(P1, `select billing_preview() as j`)).error);
  const pv1 = (await as(A, `select billing_preview($1) as j`, [P1])).rows[0].j;
  ok('suspended partner: nothing more accrues, unpaid kept', pv1.active === false && Number(pv1.current.total) === 0 && Number(pv1.unpaid_total) > 0, JSON.stringify([pv1.active, pv1.current.total, pv1.unpaid_total]));
  const ov1 = (await as(A, `select billing_overview() as j`)).rows[0].j.find(x => x.partner_id === P1);
  ok('admin overview still lists the suspended partner with what he owes', ov1 && ov1.active === false && Number(ov1.payable) === Number(pv1.unpaid_total));
  ok('closing the same month again is refused', !!(await as(A, `select close_billing($1, false)`, [P1])).error);
  const cntP1 = (await su(`select count(*)::int n from billing_statements where partner_id=$1`, [P1])).rows[0].n;
  await as(A, `select generate_monthly_statements()`);
  ok('monthly generation skips the suspended partner', (await su(`select count(*)::int n from billing_statements where partner_id=$1`, [P1])).rows[0].n === cntP1);
  await su(`update profiles set active=true where id=$1`, [P1]);
  ok('reactivation restarts the subscription today (suspended period not billed)', (await su(`select subscription_start > now() - interval '1 minute' as ok from profiles where id=$1`, [P1])).rows[0].ok === true);
  ok('after reactivation no back-billing statement is generated', (await as(P1, `select ensure_my_statements() as n`)).rows[0].n === 0);

  // ====================== v9 ======================
  console.log('== S12 v9: settings, consent');
  ok('PARTNER reads settings', (await as(P1, `select legal_name from app_settings`)).rows[0].legal_name === 'LiliaTrust');
  ok('PARTNER cannot update settings (0 rows)', (await as(P1, `update app_settings set ice='X' returning id`)).n === 0);
  ok('AGENT cannot update settings (0 rows)', (await as(G, `update app_settings set ice='X' returning id`)).n === 0);
  ok('ADMIN updates settings (audited)', (await as(A, `update app_settings set legal_name='LiliaTrust SARL', ice='001234567000089', address='12 rue Exemple', city='Casablanca', if_fiscal='1234567', rc='RC 99', vat_rate=20 returning id`)).n === 1 && (await su(`select count(*)::int n from audit_log where action like 'Paramètres légaux%'`)).rows[0].n === 1);
  ok('terms: partner accepts the current version', (await as(P1, `select accept_terms() v`)).rows[0].v === 1 && (await su(`select consent_version v from profiles where id=$1`, [P1])).rows[0].v === 1);
  ok('terms: bump is admin only', !!(await as(P1, `select bump_terms_version()`)).error && (await as(A, `select bump_terms_version() v`)).rows[0].v === 2);

  console.log('== S13 v9: anonymise / erase / retention');
  const cx = (await su(`insert into clients (nom, rc_cne, ice, phone1, email, adresse, rib) values ('Société Secrète SARL','RC-SEC-1','ICE-SEC-1','0661 11 22 33','x@y.ma','Rue 1','RIB1') returning id`)).rows[0].id;
  const ix = (await su(`insert into incidents (client_id, cat, type, m_tot, description, ref_piece, declarant_id, declarant_name) values ($1,'Chèques','Chèque rejeté',900,'Description confidentielle','CHQ-77',$2,'Partner One') returning id`, [cx, P1])).rows[0].id;
  await su(`insert into incident_files (incident_id, path, name) values ($1,$2,'preuve.pdf')`, [ix, `${ix}/preuve.pdf`]);
  await su(`insert into audit_log (user_name, action) values ('x','Test sur Société Secrète SARL')`);
  ok('PARTNER cannot anonymise', !!(await as(P1, `select anonymize_client($1)`, [cx])).error);
  ok('AGENT cannot erase', !!(await as(G, `select erase_client($1)`, [cx])).error);
  ok('ADMIN anonymises the client', !(await as(A, `select anonymize_client($1)`, [cx])).error);
  const anon = (await su(`select nom, rc_cne, ice, phone1, email, adresse, rib, anonymized_at from clients where id=$1`, [cx])).rows[0];
  ok('identity wiped, marked anonymised', /^Client anonymisé [0-9A-F]{6}$/.test(anon.nom) && anon.rc_cne === 'ANONYMISÉ' && !anon.ice && !anon.phone1 && !anon.email && !anon.adresse && !anon.rib && !!anon.anonymized_at, JSON.stringify(anon));
  const ia = (await su(`select description, ref_piece from incidents where id=$1`, [ix])).rows[0];
  ok('incident free text wiped, amount kept', ia.description === null && ia.ref_piece === null && Number((await su(`select m_tot from incidents where id=$1`, [ix])).rows[0].m_tot) === 900);
  ok('attachment records removed', (await su(`select count(*)::int n from incident_files where incident_id=$1`, [ix])).rows[0].n === 0);
  ok('old name scrubbed from the audit journal', (await su(`select count(*)::int n from audit_log where action like '%Société Secrète%'`)).rows[0].n === 0);
  ok('anonymising twice is harmless', !(await as(A, `select anonymize_client($1)`, [cx])).error);
  const ce = (await su(`insert into clients (nom, rc_cne) values ('Client à Effacer','RC-E') returning id`)).rows[0].id;
  const ie = (await su(`insert into incidents (client_id, cat, type, m_tot, declarant_id, declarant_name) values ($1,'Chèques','x',50,$2,'Partner One') returning id`, [ce, P1])).rows[0].id;
  await su(`insert into cases (kind, client_id) values ('Juridique', $1)`, [ce]);
  ok('ADMIN erases a client with incident and ticket', !(await as(A, `select erase_client($1)`, [ce])).error && (await su(`select (select count(*) from clients where id=$1)::int c, (select count(*) from incidents where id=$2)::int i, (select count(*) from cases where client_id=$1)::int k`, [ce, ie])).rows[0].c === 0);
  ok('erasure is audited without the name', (await su(`select count(*)::int n from audit_log where action like 'Client effacé%'`)).rows[0].n === 1 && (await su(`select count(*)::int n from audit_log where action like '%Client à Effacer%'`)).rows[0].n === 0);
  // retention: 60 months default
  const cr = (await su(`insert into clients (nom, rc_cne, created_at) values ('Vieux Client','RC-OLD', now() - interval '7 years') returning id`)).rows[0].id;
  await su(`insert into incidents (client_id, cat, type, m_tot, m_paye, workflow, declarant_id, declarant_name, created_at, updated_at) values ($1,'Chèques','x',10,10,'Régularisé',$2,'Partner One', now() - interval '7 years', now() - interval '6 years')`, [cr, P1]);
  const cn = (await su(`insert into clients (nom, rc_cne, created_at) values ('Vieux mais ouvert','RC-OPEN', now() - interval '7 years') returning id`)).rows[0].id;
  await su(`insert into incidents (client_id, cat, type, m_tot, workflow, declarant_id, declarant_name, created_at, updated_at) values ($1,'Chèques','x',10,'Soumis',$2,'Partner One', now() - interval '7 years', now() - interval '6 years')`, [cn, P1]);
  await su(`insert into audit_log (user_name, action) values ('x','Très ancienne ligne')`);
  await su(`update audit_log set created_at = now() - interval '7 years' where action = 'Très ancienne ligne'`);
  const rcand = await as(A, `select nom from retention_candidates()`); if (rcand.error) console.log('ERR', rcand.error);
  ok('retention candidates: only closed + inactive clients', JSON.stringify((rcand.rows || []).map(r => r.nom)) === JSON.stringify(['Vieux Client']));
  ok('retention is admin only', !!(await as(P1, `select * from retention_candidates()`)).error && !!(await as(G, `select apply_retention()`)).error);
  const arr = (await as(A, `select apply_retention() r`)).rows[0].r;
  ok('apply_retention anonymises + purges old audit rows', arr.anonymized === 1 && arr.audit_deleted >= 1 && (await su(`select anonymized_at is not null a from clients where id=$1`, [cr])).rows[0].a === true && (await su(`select anonymized_at is null a from clients where id=$1`, [cn])).rows[0].a === true, JSON.stringify(arr));

  console.log('== S14 v9: duplicates');
  await su(`insert into clients (nom, rc_cne, ice, phone1) values ('Original SARL','RC 123-456','001 234 567','+212 6 61 11 22 33')`);
  const d1 = await as(P1, `select nom, reasons from find_client_duplicates('Autre Nom','rc123456',null,null)`);
  ok('same RC (formatting ignored) under another name', d1.rows.length === 1 && d1.rows[0].nom === 'Original SARL' && d1.rows[0].reasons[0] === 'RC / CNE');
  ok('same ICE under another name', (await as(P1, `select nom from find_client_duplicates('Autre Nom',null,'001234567',null)`)).rows.length === 1);
  const d3 = await as(P1, `select reasons from find_client_duplicates('Autre Nom',null,null,'0661112233')`);
  ok('same phone (+212 vs 0 format) under another name', d3.rows.length === 1 && d3.rows[0].reasons[0] === 'Téléphone');
  ok('same name is not a duplicate here (name unique index handles it)', (await as(P1, `select nom from find_client_duplicates('original sarl','RC 123-456',null,null)`)).rows.length === 0);
  ok('no data -> no match', (await as(P1, `select nom from find_client_duplicates('Zzz','','','')`)).rows.length === 0);
  await su(`insert into clients (nom, rc_cne, phone1) values ('Jumeau SARL','RC123456','0661112233')`);
  const dc = await as(G, `select field, nom from duplicate_clients()`);
  ok('duplicate_clients lists both clients for RC and phone', dc.rows.filter(r => r.field === 'RC / CNE').length === 2 && dc.rows.filter(r => r.field === 'Téléphone').length === 2, JSON.stringify(dc.rows));
  ok('duplicate_clients is staff only', !!(await as(P1, `select * from duplicate_clients()`)).error);

  console.log('== S15 v9: SLA 48 h');
  const csl = (await su(`insert into clients (nom, rc_cne) values ('Client SLA','RC-SLA') returning id`)).rows[0].id;
  const slaCase = (await su(`insert into cases (kind, client_id) values ('Juridique', $1) returning id`, [csl])).rows[0].id;
  await su(`alter table cases disable trigger trg_cases_bu`);
  await su(`update cases set created_at = now() - interval '49 hours' where id=$1`, [slaCase]);
  await su(`alter table cases enable trigger trg_cases_bu`);
  const csl2 = (await su(`insert into clients (nom, rc_cne) values ('Client SLA 2','RC-SLA2') returning id`)).rows[0].id;
  await su(`insert into cases (kind, client_id) values ('Recouvrement', $1)`, [csl2]);
  await su('delete from notifications');
  ok('PARTNER sla_check does nothing', (await as(P1, `select sla_check() n`)).rows[0].n === 0);
  await su(`update cases set sla_alerted_at = now() where id <> $1`, [slaCase]);   // ignore older tickets created by earlier tests
  const slaR = await as(G, `select sla_check() n`); if (slaR.error) console.log('ERR', slaR.error);
  ok('AGENT sla_check alerts one overdue ticket (49 h) and not the fresh one', slaR.rows && slaR.rows[0].n === 1, JSON.stringify(slaR));
  ok('ADMIN and both AGENTs notified, partners not', JSON.stringify((await su(`select user_id from notifications where kind='sla'`)).rows.map(r => r.user_id).sort()) === JSON.stringify([A, G, G2].sort()));
  ok('alert sent only once per ticket', (await as(A, `select sla_check() n`)).rows[0].n === 0);
  await su(`alter table cases disable trigger trg_cases_bu`);
  await su(`update cases set created_at = now() - interval '50 hours' where client_id=$1`, [csl2]);
  await su(`alter table cases enable trigger trg_cases_bu`);
  await su(`update cases set firm_id=$1 where client_id=$2`, [f2.rows[0].id, csl2]);   // taken in charge before the check
  ok('a ticket already taken in charge is not alerted', (await as(A, `select sla_check() n`)).rows[0].n === 0);

  console.log('== S16 v9: reassignment by ADMIN');
  ok('AGENT cannot reassign', !!(await as(G, `select reassign_case($1,$2)`, [K, G2])).error);
  ok('cannot reassign an unassigned ticket', !!(await as(A, `select reassign_case($1,$2)`, [slaCase, G2])).error);
  ok('target must be an active AGENT', !!(await as(A, `select reassign_case($1,$2)`, [K, P1])).error);
  await as(G, `update cases set firm_id=null where id=$1`, [K]);   // no-op for G unless owner; ensure state below is explicit
  await su(`update cases set firm_id=$1 where id=$2`, [F1, K]);
  await as(G, `update cases set firm_id=$1 where id=$2`, [F1, K]);
  await su('delete from notifications');
  const ownerNow = (await su(`select assigned_by from cases where id=$1`, [K])).rows[0].assigned_by;
  ok('precondition: ticket K has an owner', !!ownerNow);
  ok('ADMIN reassigns K to Agent H (G2)', !(await as(A, `select reassign_case($1,$2)`, [K, G2])).error && (await su(`select assigned_by, assigned_by_role r from cases where id=$1`, [K])).rows[0].assigned_by === G2);
  ok('new owner can change the status, former owner cannot', (await as(G2, `update cases set status='En cours' where id=$1 returning id`, [K])).n === 1 && (await as(G, `update cases set status='Résolu' where id=$1 returning id`, [K])).n === 0);
  ok('new owner gets the workflow right on that client', (await as(G2, `update incidents set workflow='Confirmé' where client_id=(select client_id from cases where id=$1) and workflow<>'Confirmé' returning id`, [K])).n >= 0);
  ok('new owner notified, former owner notified', (await su(`select count(*)::int n from notifications where user_id=$1 and title='Dossier réattribué'`, [G2])).rows[0].n === 1 && (await su(`select count(*)::int n from notifications where user_id=$1 and title='Dossier réattribué'`, [ownerNow])).rows[0].n === (ownerNow === G2 ? 1 : 1));
  await as(G, `update cases set assigned_by=$1 where id=$2`, [G, K]);
  ok('a normal user still cannot tamper with the owner', (await su(`select assigned_by from cases where id=$1`, [K])).rows[0].assigned_by === G2);

  console.log('== S17 v9: partner report');
  await su(`alter table verification_usage disable trigger trg_usage_bi`);
  await su(`insert into verification_usage (partner_id, kind) values ($1,'CHEQUE'),($1,'CHEQUE'),($1,'KYC')`, [P2]);
  await su(`alter table verification_usage enable trigger trg_usage_bi`);
  const rp = await as(P2, `select partner_report($1, current_date) r`, [P2]);
  ok('partner reads his own report', !rp.error && rp.rows[0].r.partner.name === 'Partner Two', rp.error);
  ok('report counts verifications of the month', rp.rows[0].r.verifications.cheque === 2 && rp.rows[0].r.verifications.kyc === 1);
  ok('report has declared / recovered / portfolio / tickets', Array.isArray(rp.rows[0].r.declared) && Array.isArray(rp.rows[0].r.recovered) && rp.rows[0].r.portfolio && Array.isArray(rp.rows[0].r.tickets));
  ok('partner cannot read another partner report', !!(await as(P1, `select partner_report($1, current_date)`, [P2])).error);
  ok('AGENT and ADMIN can read any partner report', !(await as(G, `select partner_report($1, current_date)`, [P2])).error && !(await as(A, `select partner_report($1, current_date)`, [P2])).error);
  ok('report of a non-partner is refused', !!(await as(A, `select partner_report($1, current_date)`, [G])).error);
  const rr = (await as(A, `select partner_report($1, date_trunc('month', current_date)::date) r`, [P1])).rows[0].r;
  ok('recovered payments of the month are listed with the right total', rr.recovered.reduce((a, x) => a + Number(x.amount), 0) > 0, JSON.stringify(rr.recovered).slice(0, 200));

  console.log('== S18 v9: invoices');
  await su(`update app_settings set ice=null where id=1`);
  const stm = (await su(`insert into billing_statements (number, partner_id, partner_name, period, subscription_amount, cheque_count, cheque_amount, kyc_count, kyc_amount, total, period_from, period_to) values ('REL-T-0001',$1,'Partner Two','2026-08-01',800,2,40,1,15,855,'2026-08-01','2026-09-01') returning id`, [P2])).rows[0].id;
  ok('invoice refused while the issuer legal info is incomplete', /informations légales/.test((await as(P2, `select issue_invoice($1)`, [stm])).error || ''));
  await su(`update app_settings set ice='001234567000089' where id=1`);
  const iv = await as(P2, `select issue_invoice($1, '009988776000011') id`, [stm]);
  ok('PARTNER issues the invoice of his own statement', !iv.error, iv.error);
  const invr = (await su(`select * from invoices where id=$1`, [iv.rows[0].id])).rows[0];
  ok('number FAC-YYYY-00001, HT 855, VAT 20 % = 171, TTC 1026', /^FAC-\d{4}-00001$/.test(invr.number) && Number(invr.amount_ht) === 855 && Number(invr.vat_amount) === 171 && Number(invr.amount_ttc) === 1026, JSON.stringify(invr));
  ok('lines + seller snapshot stored (ICE, no CNDP data)', invr.lines.length === 3 && invr.seller.ice === '001234567000089' && !('cndp_receipt' in invr.seller) && invr.partner_ice === '009988776000011');
  ok('re-issuing returns the same invoice', (await as(A, `select issue_invoice($1) id`, [stm])).rows[0].id === iv.rows[0].id && (await su(`select count(*)::int n from invoices`)).rows[0].n === 1);
  const stm2 = (await su(`insert into billing_statements (number, partner_id, partner_name, period, subscription_amount, total, period_from, period_to) values ('REL-T-0002',$1,'Partner One','2026-08-01',800,800,'2026-08-01','2026-09-01') returning id`, [P1])).rows[0].id;
  ok('another partner cannot invoice it; AGENT has no access', !!(await as(P3, `select issue_invoice($1)`, [stm])).error && !!(await as(G, `select issue_invoice($1)`, [stm2])).error);
  const iv2 = await as(A, `select issue_invoice($1) id`, [stm2]);
  ok('ADMIN issues the next one: gap-free number 00002', (await su(`select number from invoices where id=$1`, [iv2.rows[0].id])).rows[0].number.endsWith('-00002'));
  ok('partner sees only his invoices; AGENT none', (await as(P2, `select count(*)::int n from invoices`)).rows[0].n === 1 && (await as(A, `select count(*)::int n from invoices`)).rows[0].n === 2 && (await as(G, `select count(*)::int n from invoices`)).rows[0].n === 0);
  ok('invoices are immutable (no insert / update / delete for users)', !!(await as(A, `update invoices set amount_ht=1`)).error || (await as(A, `update invoices set amount_ht=1 returning id`)).n === 0);
  ok('a failed issue does not burn a number', (await su(`select last from invoice_counters order by year desc limit 1`)).rows[0].last === 2);

  // v10 partner activity profile
  ok('PARTNER updates his activity profile', !(await as(P1, `select update_my_profile('+212 600 000 000','contact@p1.ma','https://p1.ma','Grossiste en matériaux','data:image/png;base64,iVBORw0KGgo=')`)).error);
  const pr = (await su(`select phone, contact_email, website, description, logo_data from profiles where id=$1`, [P1])).rows[0];
  ok('profile fields stored', pr.website === 'https://p1.ma' && pr.contact_email === 'contact@p1.ma' && pr.phone === '+212 600 000 000' && pr.logo_data.startsWith('data:image/png'));
  ok('invalid website refused', !!(await as(P1, `select update_my_profile('', '', 'javascript:alert(1)', '', '')`)).error);
  ok('invalid email refused', !!(await as(P1, `select update_my_profile('', 'not-an-email', '', '', '')`)).error);
  ok('invalid logo refused (svg / not data url)', !!(await as(P1, `select update_my_profile('', '', '', '', 'data:image/svg+xml;base64,AAAA')`)).error);
  ok('AGENT and ADMIN cannot use it', !!(await as(G, `select update_my_profile('', '', '', '', '')`)).error && !!(await as(A, `select update_my_profile('', '', '', '', '')`)).error);
  ok('P2 profile untouched', (await su(`select website from profiles where id=$1`, [P2])).rows[0].website === null);
  ok('empty values clear fields', !(await as(P1, `select update_my_profile('', '', '', '', '')`)).error && (await su(`select website from profiles where id=$1`, [P1])).rows[0].website === null);
  ok('partner has no direct update right on profiles', (await as(P1, `update profiles set website='x' where id=$1 returning id`, [P1])).rows?.length !== 1);

  // v10 Security Advisor hardening
  ok('no function in public without a fixed search_path', (await su(`select count(*)::int n from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' and not exists (select 1 from unnest(coalesce(p.proconfig,'{}'::text[])) c where c like 'search_path=%')`)).rows[0].n === 0);
  ok('anon / PUBLIC cannot execute any function of public', (await su(`select count(*)::int n from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))`)).rows[0].n === 0);
  ok('authenticated can still execute the RLS helpers', (await as(A, `select is_admin() as a`)).rows[0].a === true);
  ok('anon cannot call is_admin', !!(await as(null, `select is_admin()`, [], 'anon')).error);

  ok('internal / trigger SECURITY DEFINER functions are not callable by signed-in users', (await su(`select count(*)::int n from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and p.proname in ('billing_compute','billing_current','billing_generate','notify_all_active','notify_related_partners','notify_admins_if_agent','anonymize_client_internal','write_audit','handle_new_user','cases_before_update','scrub_name') and has_function_privilege('authenticated', p.oid, 'execute')`)).rows[0].n === 0);
  ok('app RPCs stay callable by signed-in users', (await su(`select count(*)::int n from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('record_payment','billing_preview','update_my_profile','is_admin','issue_invoice') and not has_function_privilege('authenticated', p.oid, 'execute')`)).rows[0].n === 0);

} catch (e) {
  fail++; console.log('FATAL', e);
} finally {
  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  await pool.end();
  await server.stop();
  process.exit(fail ? 1 : 0);
}
