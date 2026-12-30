-- „Deila forskoðun“: a link for somebody without an account to one frozen copy of one entry's draft, and what
-- they answered (PP-01; decisions 113 and 118; spec §4.3, §4.5, §4.6, §7.4, §7.5, §8.3, §8.4). Generic, every tenant.
--
--   1. The switch `shared_preview`. No row is inserted: it is off.
--   2. cms.shared_previews: a link, its question, the hash of its key and the copy of the draft it shows.
--   3. cms.shared_preview_answers: „Í lagi“ or „Þarf að breyta“, with a name as it was typed.
--   4. What ends a link, and what goes with it: triggers.
--   5. api.share_preview, api.update_shared_preview, api.close_shared_preview, api.remove_preview_answer, by a member.
--   6. api.worker_shared_preview: the one place that says whether a link is open, and what it shows.
--      api.worker_answer_shared_preview: an answer. api.worker_end_shared_previews: the sweep's.
--   7. api.shared_preview_list and api.preview_answer_list: what the editor reads.
--   8. The mail to the person who made the link, when an answer has come.
--
-- **The key** is 32 random bytes that the app makes and gives the editor once. Here is only its SHA-256, in hex,
-- which no editor can read: it is in no grant of authenticated's and in no view.
--
-- **The copy is the database's own.** A trigger takes it from the draft, whatever is sent, and no role has a grant
-- to write it; api.share_preview and api.update_shared_preview hold the entry's row and the draft's, in the order of
-- the commits, and refuse another version than the one the editor had on the screen. A later save changes nothing
-- in it. A row is open exactly as long as it has its copy.
--
-- **The files' details are frozen with it**, in `files`: the caption, the credit, the library's alt text and the focal
-- point of each file the draft names, which are kept with the file and not in the draft, and change without a save of
-- it. Of a file only whether it is in the trash, and where it is stored, is asked for as a link is read.
--
-- **A link works while all of this holds:** it is not closed, its seven days are not over, the entry is not in the
-- trash, the tenant is active, the switch is on, and the person who made it is a member. api.worker_shared_preview asks it,
-- and everything that serves a reader goes through that function, on every request.
-- Three of them also end it here, for good, so that its copy is gone and nothing that is undone later opens it
-- again: the trash and the end of the membership by trigger, and the seven days by the sweep.
-- A link that ends with no answer is deleted; with one, the row stays for its question and its maker, without the copy.
--
-- **Nothing records that a link was opened** (decision 117.3). Who made it is stored, since the mail goes to them
-- and their membership is asked; no view shows it.
--
-- An entry that has never been published has no slug in the answer: until then its slug follows the title, so a
-- later save would show in the address. It gets the temporary one of every entry without an address (§7.5).
--
-- Turning the switch off closes nothing: no link opens meanwhile, and none can be made or updated. Turned on again
-- within its seven days, a link works again.
--
-- Deploy order and compatibility. This migration first, then the code. Deployed code calls none of it, and calls
-- api.editor_mail_claim with the kinds it has. A rolled back app leaves the links as they are; its preview endpoint
-- finds no entry with a link's id and refuses the token, so nothing is shown. Additive and forward-only: two tables,
-- eight functions, two views, triggers on cms.entries and cms.memberships, two checks replaced by wider ones, and
-- api.editor_mail_claim replaced with the same signature. Every function is SECURITY INVOKER with search_path = '' and
-- schema-qualified names; PUBLIC has no EXECUTE through the global default privileges, and the other API roles are
-- revoked explicitly.

-- Past 5 s the migration fails, whole, having changed nothing, and is simply run again.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The switch.
alter table cms.feature_switches
  drop constraint feature_switches_feature_known,
  add constraint feature_switches_feature_known check (feature in (
    'status_by_content', 'retention_expiry', 'housekeeping_off', 'shared_releases', 'send_again', 'asset_undo',
    'publish_mail', 'help_request', 'scheduled_withdrawal', 'scheduled_publishing', 'link_check', 'shared_preview'));

-- ---------------------------------------------------------------------------
-- 2. The links.
create table cms.shared_previews (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  entry_id uuid not null,
  -- No foreign key: that they are a member is asked, and the end of the membership closes the link.
  made_by uuid not null default auth.uid(),
  question text not null constraint shared_previews_question_length
    check (pg_catalog.char_length(question) <= 500 and pg_catalog.btrim(question, E' \t\r\n') <> ''),
  key_hash text not null constraint shared_previews_key_hash_shape check (key_hash ~ '^[0-9a-f]{64}$'),
  -- The copy, and its number, which goes up each time it is replaced.
  copy int not null default 1,
  draft_version int not null,
  schema_version int not null,
  data jsonb,
  -- { <a file's id>: { default_alt, caption, credit, focal_x, focal_y } }, of the files `data` names (section 4).
  files jsonb,
  ends_at timestamptz not null default (now() + interval '7 days'),
  closed_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, entry_id) references cms.entries (tenant_id, id) on delete cascade,
  constraint shared_previews_open_has_copy check (
    (closed_at is null and data is not null and files is not null) or (closed_at is not null and data is null and files is null))
);
create unique index shared_previews_key on cms.shared_previews (key_hash);
create unique index shared_previews_one_open on cms.shared_previews (tenant_id, entry_id) where closed_at is null;
create index shared_previews_entry on cms.shared_previews (tenant_id, entry_id);
create index shared_previews_maker on cms.shared_previews (tenant_id, made_by) where closed_at is null;
create index shared_previews_ending on cms.shared_previews (ends_at) where closed_at is null;

alter table cms.shared_previews enable row level security;

-- The membership policy of the other tenant tables, verbatim, for each command.
create policy shared_previews_select_member on cms.shared_previews
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = shared_previews.tenant_id and m.user_id = (select auth.uid())
  ));
create policy shared_previews_insert_member on cms.shared_previews
  for insert to authenticated
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = shared_previews.tenant_id and m.user_id = (select auth.uid())
  ));
create policy shared_previews_update_member on cms.shared_previews
  for update to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = shared_previews.tenant_id and m.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = shared_previews.tenant_id and m.user_id = (select auth.uid())
  ));
create policy shared_previews_delete_member on cms.shared_previews
  for delete to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = shared_previews.tenant_id and m.user_id = (select auth.uid())
  ));

-- authenticated: neither the hash, the draft's copy nor who made it can be read, and neither the copy nor a time can be
-- written. `files` can be read: api.shared_preview_list compares it with the library as it is now.
-- service_role reads all of it, closes and deletes, and never makes one.
revoke all on cms.shared_previews from public, anon, authenticated, service_role;
grant select (id, tenant_id, entry_id, question, copy, draft_version, files, ends_at, closed_at), delete on cms.shared_previews to authenticated;
grant insert (tenant_id, entry_id, question, key_hash) on cms.shared_previews to authenticated;
grant update (copy, closed_at) on cms.shared_previews to authenticated;
grant select, delete on cms.shared_previews to service_role;
grant update (closed_at) on cms.shared_previews to service_role;

-- Whose it is, is the session's, whatever is sent (decision 11).
create trigger shared_previews_force_actor
  before insert on cms.shared_previews
  for each row execute function private.force_actor('made_by');
create trigger shared_previews_check_actor
  after insert on cms.shared_previews
  for each row execute function private.check_actor('made_by');

-- ---------------------------------------------------------------------------
-- 3. The answers. The name is as it was typed, and proves nothing. `copy` and `draft_version` say what was answered.
create table cms.shared_preview_answers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  entry_id uuid not null,
  preview_id uuid not null,
  copy int not null,
  draft_version int not null,
  name text not null constraint shared_preview_answers_name_length
    check (pg_catalog.char_length(name) <= 80 and pg_catalog.btrim(name, E' \t\r\n') <> ''),
  verdict text not null constraint shared_preview_answers_verdict_known check (verdict in ('ok', 'change')),
  comment text constraint shared_preview_answers_comment_length
    check (pg_catalog.char_length(comment) <= 2000 and pg_catalog.btrim(comment, E' \t\r\n') <> ''),
  answered_at timestamptz not null default now(),
  foreign key (tenant_id, entry_id) references cms.entries (tenant_id, id) on delete cascade,
  foreign key (tenant_id, preview_id) references cms.shared_previews (tenant_id, id) on delete cascade,
  constraint shared_preview_answers_change_says_what check (verdict <> 'change' or comment is not null)
);
create index shared_preview_answers_entry on cms.shared_preview_answers (tenant_id, entry_id, answered_at);
create index shared_preview_answers_preview on cms.shared_preview_answers (tenant_id, preview_id);
create index shared_preview_answers_at on cms.shared_preview_answers (answered_at);

alter table cms.shared_preview_answers enable row level security;

create policy shared_preview_answers_select_member on cms.shared_preview_answers
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = shared_preview_answers.tenant_id and m.user_id = (select auth.uid())
  ));
create policy shared_preview_answers_delete_member on cms.shared_preview_answers
  for delete to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = shared_preview_answers.tenant_id and m.user_id = (select auth.uid())
  ));

-- An editor reads and removes, and never writes one. Nobody changes one.
revoke all on cms.shared_preview_answers from public, anon, authenticated, service_role;
grant select, delete on cms.shared_preview_answers to authenticated;
grant select on cms.shared_preview_answers to service_role;
grant insert (tenant_id, entry_id, preview_id, copy, draft_version, name, verdict, comment) on cms.shared_preview_answers to service_role;

-- ---------------------------------------------------------------------------
-- 4. The copy, taken from the draft and the library as a link is made and each time `copy` is given another number,
-- whatever else it is given. Any other write leaves the copy as it was. Closed, it is gone, and a closed link stays closed.
-- draft_refs holds exactly the draft's references (20261102000400_refs.sql), so the draft is not walked again. What is
-- taken of a file is what api.shared_preview_list compares (section 7): the two are changed together.
create function private.copy_shared_draft()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.closed_at is not null then
      raise exception 'shared_previews: a closed link stays closed' using errcode = '23514';
    end if;
    if new.closed_at is not null then
      new.copy := old.copy;
      new.data := null;
      new.files := null;
      return new;
    end if;
    if new.copy is not distinct from old.copy then
      new.draft_version := old.draft_version;
      new.schema_version := old.schema_version;
      new.data := old.data;
      new.files := old.files;
      return new;
    end if;
    new.copy := old.copy + 1;
  else
    new.copy := 1;
  end if;
  select d.version, d.schema_version, d.data into new.draft_version, new.schema_version, new.data
  from cms.drafts d
  where d.tenant_id = new.tenant_id and d.entry_id = new.entry_id;
  select coalesce(pg_catalog.jsonb_object_agg(a.id, pg_catalog.jsonb_build_object(
           'default_alt', a.default_alt, 'caption', a.caption, 'credit', a.credit, 'focal_x', a.focal_x, 'focal_y', a.focal_y)), '{}'::jsonb)
  into new.files
  from cms.assets a
  where a.tenant_id = new.tenant_id
    and a.id in (select r.target_asset_id from cms.draft_refs r where r.tenant_id = new.tenant_id and r.entry_id = new.entry_id);
  return new;
end;
$$;
revoke all on function private.copy_shared_draft() from public, anon, authenticated, service_role;
create trigger shared_previews_copy_draft
  before insert or update on cms.shared_previews
  for each row execute function private.copy_shared_draft();

-- A link that is closed and has no answer has nothing left to be there for: as it closes, and as its last answer goes.
create function private.forget_unanswered_preview()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid := old.tenant_id;
  v_id uuid;
begin
  if tg_table_name = 'shared_previews' then
    v_id := old.id;
  else
    v_id := old.preview_id;
  end if;
  delete from cms.shared_previews l
  where l.tenant_id = v_tenant_id and l.id = v_id and l.closed_at is not null
    and not exists (select 1 from cms.shared_preview_answers a where a.tenant_id = l.tenant_id and a.preview_id = l.id);
  return null;
end;
$$;
revoke all on function private.forget_unanswered_preview() from public, anon, authenticated, service_role;
create trigger shared_previews_forget
  after update on cms.shared_previews
  for each row when (old.closed_at is null and new.closed_at is not null)
  execute function private.forget_unanswered_preview();
create trigger shared_preview_answers_forget
  after delete on cms.shared_preview_answers
  for each row execute function private.forget_unanswered_preview();

-- The entry was put in the trash, or the person who made the link is no longer a member: it is closed, in that
-- transaction. Taking either back opens nothing again.
create function private.close_shared_previews()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_table_name = 'entries' then
    update cms.shared_previews l set closed_at = pg_catalog.now()
    where l.tenant_id = old.tenant_id and l.entry_id = old.id and l.closed_at is null;
  else
    update cms.shared_previews l set closed_at = pg_catalog.now()
    where l.tenant_id = old.tenant_id and l.made_by = old.user_id and l.closed_at is null;
  end if;
  return null;
end;
$$;
revoke all on function private.close_shared_previews() from public, anon, authenticated, service_role;
create trigger entries_close_shared_previews
  after update on cms.entries
  for each row when (old.archived_at is null and new.archived_at is not null)
  execute function private.close_shared_previews();
create trigger memberships_close_shared_previews
  after delete on cms.memberships
  for each row execute function private.close_shared_previews();

-- ---------------------------------------------------------------------------
-- 5. By a member. The entry's row first, then the draft's, as the commit of a publish does.
--   not_found, tenant_inactive, feature_off
--   trashed            the entry is in the trash
--   version_conflict   the draft is at another version than the one named
-- A new link, which ends the one there was. Answers its id. Seven days from now, by the database's clock.
create function api.share_preview(p_entry_id uuid, p_expected_version int, p_question text, p_key_hash text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_archived_at timestamptz;
  v_status text;
  v_version int;
  v_id uuid;
begin
  if p_expected_version is null or p_question is null or p_key_hash is null then
    raise exception 'p_expected_version, p_question and p_key_hash are required' using errcode = '22023';
  end if;
  select e.tenant_id, e.archived_at into v_tenant_id, v_archived_at
  from cms.entries e
  where e.id = p_entry_id
  for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  if not exists (select 1 from cms.feature_switches f
                 where f.feature = 'shared_preview' and (f.tenant_id is null or f.tenant_id = v_tenant_id)) then
    raise exception 'feature_off' using errcode = 'P0001';
  end if;
  if v_archived_at is not null then
    raise exception 'trashed' using errcode = 'P0001';
  end if;
  select d.version into v_version from cms.drafts d
  where d.tenant_id = v_tenant_id and d.entry_id = p_entry_id
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_version <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;
  update cms.shared_previews l set closed_at = pg_catalog.now()
  where l.tenant_id = v_tenant_id and l.entry_id = p_entry_id and l.closed_at is null;
  insert into cms.shared_previews (tenant_id, entry_id, question, key_hash)
  values (v_tenant_id, p_entry_id, p_question, p_key_hash)
  returning id into v_id;
  return v_id;
end;
$$;

-- What the open link shows is the draft as it is now. Answers the copy's number. The seven days are as they were.
--   not_open           there is no open link
-- The link shows the draft's version and its files' details already: nothing is replaced, so nobody is asked to look again.
create function api.update_shared_preview(p_entry_id uuid, p_expected_version int)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_archived_at timestamptz;
  v_status text;
  v_version int;
  v_id uuid;
  v_shown int;
  v_copy int;
begin
  if p_expected_version is null then
    raise exception 'p_expected_version is required' using errcode = '22023';
  end if;
  select e.tenant_id, e.archived_at into v_tenant_id, v_archived_at
  from cms.entries e
  where e.id = p_entry_id
  for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  if not exists (select 1 from cms.feature_switches f
                 where f.feature = 'shared_preview' and (f.tenant_id is null or f.tenant_id = v_tenant_id)) then
    raise exception 'feature_off' using errcode = 'P0001';
  end if;
  if v_archived_at is not null then
    raise exception 'trashed' using errcode = 'P0001';
  end if;
  select d.version into v_version from cms.drafts d
  where d.tenant_id = v_tenant_id and d.entry_id = p_entry_id
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_version <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;
  select l.id, l.draft_version, l.copy into v_id, v_shown, v_copy
  from cms.shared_previews l
  where l.tenant_id = v_tenant_id and l.entry_id = p_entry_id and l.closed_at is null and l.ends_at > pg_catalog.now()
  for no key update;
  if not found then
    raise exception 'not_open' using errcode = 'P0001';
  end if;
  if v_shown <> v_version or (select s.files_changed from api.shared_preview_list s where s.id = v_id) then
    update cms.shared_previews l set copy = l.copy + 1
    where l.tenant_id = v_tenant_id and l.id = v_id
    returning l.copy into v_copy;
  end if;
  return v_copy;
end;
$$;

-- False when none was open. Never refused for the switch or a suspended tenant: ending one is always allowed.
create function api.close_shared_preview(p_entry_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
begin
  select e.tenant_id into v_tenant_id from cms.entries e where e.id = p_entry_id for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update cms.shared_previews l set closed_at = pg_catalog.now()
  where l.tenant_id = v_tenant_id and l.entry_id = p_entry_id and l.closed_at is null;
  return found;
end;
$$;

-- By anyone who edits the tenant, as a note (20270101100000_people.sql). False when it was gone already.
create function api.remove_preview_answer(p_answer_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from cms.shared_preview_answers a where a.id = p_answer_id;
  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. For the app's privileged code. A link by its id (the preview endpoint, from a verified token) or by its key's
-- hash (the page a reader has open), one of the two. Null: there is no such link. Otherwise
--   { open: false }, for any of the reasons in the head of this file, and nothing says which; or
--   { open: true, id, tenant_id, tenant_slug, tenant_name, question, copy,
--     entry, draft, assets }, the last three in the shape of api.worker_preview_draft, with the copy as the draft and
--     the files' details as they were frozen with it. A file deleted for good since is left out.
create function api.worker_shared_preview(p_id uuid, p_key_hash text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_link cms.shared_previews;
  v_entry cms.entries;
  v_tenant cms.tenants;
begin
  if pg_catalog.num_nonnulls(p_id, p_key_hash) <> 1 then
    raise exception 'p_id or p_key_hash is required, and not both' using errcode = '22023';
  end if;
  if p_id is not null then
    select * into v_link from cms.shared_previews l where l.id = p_id;
  else
    select * into v_link from cms.shared_previews l where l.key_hash = p_key_hash;
  end if;
  if v_link.id is null then
    return null;
  end if;
  select * into v_entry from cms.entries e where e.tenant_id = v_link.tenant_id and e.id = v_link.entry_id;
  select * into v_tenant from cms.tenants t where t.id = v_link.tenant_id;
  if v_link.closed_at is not null or v_link.ends_at <= pg_catalog.now()
     or v_entry.id is null or v_entry.archived_at is not null
     or v_tenant.status is distinct from 'active'
     or not exists (select 1 from cms.feature_switches f
                    where f.feature = 'shared_preview' and (f.tenant_id is null or f.tenant_id = v_link.tenant_id))
     or not exists (select 1 from cms.memberships m where m.tenant_id = v_link.tenant_id and m.user_id = v_link.made_by) then
    return pg_catalog.jsonb_build_object('open', false);
  end if;
  return pg_catalog.jsonb_build_object(
    'open', true, 'id', v_link.id, 'tenant_id', v_tenant.id, 'tenant_slug', v_tenant.slug, 'tenant_name', v_tenant.name,
    'question', v_link.question, 'copy', v_link.copy,
    'entry', pg_catalog.jsonb_build_object(
               'id', v_entry.id, 'type', v_entry.type,
               -- Until the first publication it follows the title of the latest save (the head of this file).
               'slug', case when v_entry.first_published_at is not null then v_entry.slug end,
               'archived', false,
               'first_published_at', v_entry.first_published_at, 'last_published_at', v_entry.last_published_at),
    'draft', pg_catalog.jsonb_build_object('data', v_link.data, 'version', v_link.draft_version,
                                           'schema_version', v_link.schema_version),
    'assets', coalesce((
      select pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object(
                 'id', a.id, 'filename', a.filename, 'mime', a.mime, 'width', a.width,
                 'height', a.height, 'focal_x', f.value -> 'focal_x', 'focal_y', f.value -> 'focal_y',
                 'default_alt', f.value -> 'default_alt', 'original_path', a.original_path,
                 'archived', a.archived_at is not null,
                 'caption', f.value -> 'caption', 'credit', f.value -> 'credit',
                 'bytes', a.bytes, 'pages', a.pages)
             order by a.id)
      from pg_catalog.jsonb_each(v_link.files) f
      join cms.assets a on a.tenant_id = v_link.tenant_id and a.id = f.key::uuid
    ), '[]'::jsonb));
end;
$$;

-- An answer, for the copy the reader had: 'answered', or
--   closed    the link is not open, or there is none with this key
--   changed   the copy has been replaced since
--   full      it has its 20
-- The link's row is held, so of an answer and a new copy, a closing or another answer at once, the second sees the first.
create function api.worker_answer_shared_preview(p_key_hash text, p_copy int, p_name text, p_verdict text, p_comment text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_link record;
begin
  if p_key_hash is null or p_copy is null then
    raise exception 'p_key_hash and p_copy are required' using errcode = '22023';
  end if;
  select l.id, l.tenant_id, l.entry_id, l.copy, l.draft_version into v_link
  from cms.shared_previews l
  where l.key_hash = p_key_hash
  for no key update;
  if not found or (api.worker_shared_preview(v_link.id, null) ->> 'open')::boolean is distinct from true then
    return 'closed';
  end if;
  if v_link.copy <> p_copy then
    return 'changed';
  end if;
  if (select count(*) from cms.shared_preview_answers a where a.tenant_id = v_link.tenant_id and a.preview_id = v_link.id) >= 20 then
    return 'full';
  end if;
  insert into cms.shared_preview_answers (tenant_id, entry_id, preview_id, copy, draft_version, name, verdict, comment)
  values (v_link.tenant_id, v_link.entry_id, v_link.id, v_link.copy, v_link.draft_version, p_name, p_verdict, p_comment);
  return 'answered';
end;
$$;

-- The sweep: closes the links whose seven days are over, by the database's clock, whatever became of their tenant.
-- Answers how many. One that something else holds waits for the next run.
create function api.worker_end_shared_previews(p_limit int default 200)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count int;
begin
  update cms.shared_previews l set closed_at = pg_catalog.now()
  where l.id in (
    select x.id from cms.shared_previews x
    where x.closed_at is null and x.ends_at <= pg_catalog.now()
    order by x.ends_at, x.id
    limit least(greatest(coalesce(p_limit, 200), 1), 1000)
    for no key update skip locked);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. What the editor reads: the link that is open, and the answers of all of the entry's links, by the day and not the
-- time, as a note. Neither says who made the link, and neither can hold the key's hash or the copy. `files_changed`: the
-- library has other details of the draft's files than the link shows; of a draft at another version it says nothing.
create view api.shared_preview_list with (security_invoker = true) as
select l.id, l.tenant_id, l.entry_id, l.question, l.copy, l.draft_version, l.ends_at,
  l.files is distinct from (
    select coalesce(pg_catalog.jsonb_object_agg(a.id, pg_catalog.jsonb_build_object(
             'default_alt', a.default_alt, 'caption', a.caption, 'credit', a.credit, 'focal_x', a.focal_x, 'focal_y', a.focal_y)), '{}'::jsonb)
    from cms.assets a
    where a.tenant_id = l.tenant_id
      and a.id in (select r.target_asset_id from cms.draft_refs r where r.tenant_id = l.tenant_id and r.entry_id = l.entry_id)
  ) as files_changed
from cms.shared_previews l
where l.closed_at is null and l.ends_at > pg_catalog.now() and exists (
  select 1 from cms.memberships m
  where m.tenant_id = l.tenant_id and m.user_id = (select auth.uid())
);

-- `copy_replaced`: the answer was to a copy that its link shows no longer, also when only a file's details made it another
-- and the draft's version is the same. `link_open`: the link it came by is the one in api.shared_preview_list.
create view api.preview_answer_list with (security_invoker = true) as
select a.id, a.tenant_id, a.entry_id, l.question, a.name, a.verdict, a.comment, a.draft_version,
  a.copy <> l.copy as copy_replaced,
  l.closed_at is null and l.ends_at > pg_catalog.now() as link_open,
  (a.answered_at at time zone 'UTC')::date as answered_on,
  pg_catalog.row_number() over (partition by a.tenant_id, a.entry_id order by a.answered_at, a.id)::int as place
from cms.shared_preview_answers a
join cms.shared_previews l on l.tenant_id = a.tenant_id and l.id = a.preview_id
where exists (
  select 1 from cms.memberships m
  where m.tenant_id = a.tenant_id and m.user_id = (select auth.uid())
);

-- ---------------------------------------------------------------------------
-- 8. The mail (the mail principle of decision 113.3: a reviewer's answer), to the person who made the link, behind
-- `publish_mail`. One to an answer.
alter table cms.editor_mails
  drop constraint editor_mails_kind_known,
  add constraint editor_mails_kind_known check (kind in (
    'publish_unconfirmed', 'publish_resolved', 'help_request', 'help_receipt', 'withdrawal_failed', 'publication_failed',
    'preview_answer'));

-- The answers somebody has to be told of, the tenants in turn, by the rules of api.editor_mail_publications_due: an active
-- tenant with the switch on, a maker who is still a member, an entry outside the trash; asked for the first time within three
-- hours of the answer, and again for a mail whose sending failed.
create function api.editor_mail_answers_due(p_now timestamptz, p_limit int default 20)
returns table (answer_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select o.id
  from (
    select a.id, a.answered_at, pg_catalog.row_number() over (partition by a.tenant_id order by a.answered_at, a.id) as turn
    from cms.shared_preview_answers a
    join cms.shared_previews l on l.tenant_id = a.tenant_id and l.id = a.preview_id
    join cms.entries e on e.tenant_id = a.tenant_id and e.id = a.entry_id and e.archived_at is null
    join cms.tenants t on t.id = a.tenant_id and t.status = 'active'
    left join cms.editor_mails m on m.kind = 'preview_answer' and m.subject_id = a.id and m.user_id = l.made_by
    where a.answered_at > p_now - interval '72 hours'
      and case when m.id is null then a.answered_at > p_now - interval '3 hours'
               else m.state = 'failed' and m.attempts < 3 and m.attempted_at <= p_now - m.attempts * interval '10 minutes' end
      and exists (select 1 from cms.feature_switches f
                  where f.feature = 'publish_mail' and (f.tenant_id is null or f.tenant_id = a.tenant_id))
      and exists (select 1 from cms.memberships mb where mb.tenant_id = a.tenant_id and mb.user_id = l.made_by)
  ) o
  order by o.turn, o.answered_at, o.id
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

-- The claim, from its one definition (20270103100000_timed_publication.sql) with only this kind added. The title is the
-- draft's: an entry that was never published can be shared. Nothing the reader typed is answered.
create or replace function api.editor_mail_claim(p_kind text, p_subject_id uuid, p_now timestamptz)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_request cms.publish_requests;
  v_tenant cms.tenants;
  v_tenant_id uuid;
  v_entry_id uuid;
  v_user_id uuid;
  v_feature text;
  v_entry_type text;
  v_entry_title text;
  v_id uuid;
  v_attempt int;
begin
  if p_kind is null or p_subject_id is null or p_now is null then
    raise exception 'p_kind, p_subject_id and p_now are required' using errcode = '22023';
  end if;
  if p_kind in ('publish_unconfirmed', 'publish_resolved') then
    select * into v_request from cms.publish_requests r
    where r.id = p_subject_id and r.action = 'publish' and r.status = 'committed';
    if not found then
      return pg_catalog.jsonb_build_object('result', 'not_found');
    end if;
    v_tenant_id := v_request.tenant_id;
    v_user_id := v_request.requested_by;
    v_feature := 'publish_mail';
  elsif p_kind = 'withdrawal_failed' then
    select * into v_request from cms.publish_requests r
    where r.id = p_subject_id and r.action = 'unpublish' and r.scheduled_for is not null and r.status in ('failed', 'committed');
    if not found then
      return pg_catalog.jsonb_build_object('result', 'not_found');
    end if;
    v_tenant_id := v_request.tenant_id;
    v_user_id := v_request.requested_by;
    v_feature := 'publish_mail';
  elsif p_kind = 'publication_failed' then
    select * into v_request from cms.publish_requests r
    where r.id = p_subject_id and r.action = 'publish' and r.scheduled_for is not null and r.status in ('failed', 'failed_validation');
    if not found then
      return pg_catalog.jsonb_build_object('result', 'not_found');
    end if;
    v_tenant_id := v_request.tenant_id;
    v_user_id := v_request.requested_by;
    v_feature := 'publish_mail';
  elsif p_kind = 'preview_answer' then
    select a.tenant_id, l.made_by, a.entry_id into v_tenant_id, v_user_id, v_entry_id
    from cms.shared_preview_answers a
    join cms.shared_previews l on l.tenant_id = a.tenant_id and l.id = a.preview_id
    join cms.entries e on e.tenant_id = a.tenant_id and e.id = a.entry_id and e.archived_at is null
    where a.id = p_subject_id;
    if not found then
      return pg_catalog.jsonb_build_object('result', 'not_found');
    end if;
    v_feature := 'publish_mail';
  elsif p_kind = 'help_receipt' then
    select m.tenant_id, m.user_id into v_tenant_id, v_user_id from cms.editor_mails m
    where m.kind = 'help_request' and m.subject_id = p_subject_id and m.state = 'sent';
    if not found then
      return pg_catalog.jsonb_build_object('result', 'not_found');
    end if;
    v_feature := 'help_request';
  else
    raise exception 'p_kind must be publish_unconfirmed, publish_resolved, withdrawal_failed, publication_failed, preview_answer or help_receipt' using errcode = '22023';
  end if;

  if not exists (select 1 from cms.feature_switches f
                 where f.feature = v_feature and (f.tenant_id is null or f.tenant_id = v_tenant_id)) then
    return pg_catalog.jsonb_build_object('result', 'feature_off');
  end if;
  select * into v_tenant from cms.tenants t where t.id = v_tenant_id;
  if v_tenant.status is distinct from 'active' then
    return pg_catalog.jsonb_build_object('result', 'tenant_inactive');
  end if;
  if not exists (select 1 from cms.memberships mb where mb.tenant_id = v_tenant_id and mb.user_id = v_user_id) then
    return pg_catalog.jsonb_build_object('result', 'not_member');
  end if;

  if v_feature = 'publish_mail' then
    -- Null for an answer, which is about no request: nothing is newer than it, and it has no revision.
    v_entry_id := coalesce(v_entry_id, v_request.entry_id);
    if exists (select 1 from cms.publish_requests x
               where x.tenant_id = v_request.tenant_id and x.entry_id = v_request.entry_id
                 and (x.requested_at, x.id) > (v_request.requested_at, v_request.id)) then
      return pg_catalog.jsonb_build_object('result', 'superseded');
    end if;
    if p_kind = 'publish_resolved' and not exists (
         select 1 from cms.editor_mails m
         where m.kind = 'publish_unconfirmed' and m.subject_id = p_subject_id and m.user_id = v_user_id and m.state = 'sent') then
      return pg_catalog.jsonb_build_object('result', 'no_first_mail');
    end if;
    select e.type into v_entry_type from cms.entries e
    where e.tenant_id = v_tenant_id and e.id = v_entry_id;
    -- A withdrawal names no version: what it took down, or was to, is the last one published.
    select v.title into v_entry_title from cms.revisions v
    where v.tenant_id = v_request.tenant_id and v.entry_id = v_request.entry_id
      and (v.id = v_request.revision_id or p_kind = 'withdrawal_failed')
    order by v.committed_at desc, v.id desc
    limit 1;
    if p_kind in ('publication_failed', 'preview_answer') then
      select d.title into v_entry_title from cms.drafts d
      where d.tenant_id = v_tenant_id and d.entry_id = v_entry_id;
    end if;
  end if;

  -- The first claim inserts. Of two at once, one inserts; the other waits for it and inserts nothing.
  insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, attempted_at)
  values (v_tenant_id, v_user_id, p_kind, p_subject_id, p_now)
  on conflict (kind, subject_id, user_id) do nothing
  returning id, attempts into v_id, v_attempt;
  if v_id is null then
    -- Claimed before: only a definite failure with attempts left, and due, is taken again. Two at once:
    -- the second finds the row `sending`.
    update cms.editor_mails m
    set state = 'sending', attempts = m.attempts + 1, attempted_at = p_now
    where m.kind = p_kind and m.subject_id = p_subject_id and m.user_id = v_user_id
      and m.state = 'failed' and m.attempts < 3
      and m.attempted_at <= p_now - m.attempts * interval '10 minutes'
    returning m.id, m.attempts into v_id, v_attempt;
    if v_id is null then
      return pg_catalog.jsonb_build_object('result', 'duplicate');
    end if;
  end if;
  return pg_catalog.jsonb_build_object(
    'result', 'claimed', 'id', v_id, 'attempt', v_attempt,
    'tenant_id', v_tenant_id, 'tenant_slug', v_tenant.slug, 'tenant_name', v_tenant.name, 'user_id', v_user_id)
    || case when v_feature = 'publish_mail' then pg_catalog.jsonb_build_object(
         'entry_id', v_entry_id, 'entry_type', v_entry_type, 'entry_title', v_entry_title)
       else '{}'::jsonb end;
end;
$$;


-- ---------------------------------------------------------------------------
-- 9. Grants.
revoke all on api.shared_preview_list, api.preview_answer_list from public, anon, authenticated, service_role;
grant select on api.shared_preview_list, api.preview_answer_list to authenticated;

revoke all on function api.share_preview(uuid, int, text, text), api.update_shared_preview(uuid, int), api.close_shared_preview(uuid),
  api.remove_preview_answer(uuid) from public, anon, service_role;
grant execute on function api.share_preview(uuid, int, text, text), api.update_shared_preview(uuid, int), api.close_shared_preview(uuid),
  api.remove_preview_answer(uuid) to authenticated;
revoke all on function api.worker_shared_preview(uuid, text), api.worker_answer_shared_preview(text, int, text, text, text),
  api.worker_end_shared_previews(int), api.editor_mail_answers_due(timestamptz, int) from public, anon, authenticated;
grant execute on function api.worker_shared_preview(uuid, text), api.worker_answer_shared_preview(text, int, text, text, text),
  api.worker_end_shared_previews(int), api.editor_mail_answers_due(timestamptz, int) to service_role;
