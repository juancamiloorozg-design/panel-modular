-- Run on a dedicated Neon database, using the server's database owner.
begin;

create schema if not exists oficio_private;
revoke all on schema oficio_private from public;

create table oficio_private.users (
  id uuid primary key default gen_random_uuid(),
  firebase_uid text not null unique,
  email text not null,
  email_confirmed_at timestamptz
);
create unique index oficio_users_email on oficio_private.users (lower(email));
alter table oficio_private.users enable row level security;


create table oficio_private.businesses (
  id uuid primary key,
  data jsonb not null check (jsonb_typeof(data) = 'object' and coalesce(data->>'id', '') = id::text),
  version integer not null default 1 check (version > 0),
  public_key text unique check (public_key ~ '^[a-f0-9]{48}$'),
  billing_status text not null default 'pilot' check (billing_status in ('pilot','active','suspended')),
  updated_at timestamptz not null default now()
);

create table oficio_private.members (
  business_id uuid not null references oficio_private.businesses(id) on delete cascade,
  user_id uuid not null references oficio_private.users(id) on delete cascade,
  role text not null check (role in ('owner','editor','reader')),
  primary key (business_id, user_id)
);
create index oficio_members_user on oficio_private.members(user_id, business_id);
alter table oficio_private.businesses enable row level security;
alter table oficio_private.members enable row level security;

create function public.oficio_list(p_actor uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(
    (case when m.role = 'owner'
      then b.data || jsonb_build_object('website', coalesce(b.data->'website', '{}'::jsonb) ||
        jsonb_build_object('key', b.public_key))
      else b.data - 'website' end) ||
    jsonb_build_object('version', b.version, 'accessRole', case when m.role = 'owner' then 'admin' else m.role end)
    order by b.updated_at desc, b.id), '[]'::jsonb)
  from oficio_private.members m join oficio_private.businesses b on b.id = m.business_id
  where m.user_id = p_actor;
$$;

create function public.oficio_create(p_actor uuid, p_id uuid, p_data jsonb)
returns integer
language plpgsql security definer set search_path = ''
as $$
begin
  if p_actor is null or not exists (select 1 from oficio_private.users where id = p_actor and email_confirmed_at is not null) then
    return 403;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text, 0));
  if (select count(*) from oficio_private.members where user_id = p_actor and role = 'owner') >= 20 then
    return 409;
  end if;
  insert into oficio_private.businesses(id, data) values (p_id, p_data);
  insert into oficio_private.members(business_id, user_id, role) values (p_id, p_actor, 'owner');
  return 201;
end;
$$;

create function public.oficio_update(p_actor uuid, p_id uuid, p_version integer, p_section text, p_data jsonb, p_key text)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare member_role text;
begin
  select role into member_role from oficio_private.members where business_id = p_id and user_id = p_actor for share;
  if member_role is null or member_role = 'reader' or
     (member_role <> 'owner' and p_section not in ('catalog','offers','branches')) then
    return 403;
  end if;
  if p_section not in ('settings','website','catalog','offers','branches') then return 422; end if;
  update oficio_private.businesses
  set data = case
        when p_section = 'settings' then data || (p_data - array['id','catalog','offers','branches','website'])
        else jsonb_set(data, array[p_section], p_data->p_section, true)
      end,
      version = version + 1,
      public_key = case when p_section = 'website' then p_key else public_key end,
      updated_at = now()
  where id = p_id and version = p_version and billing_status <> 'suspended';
  if found then return 200; end if;
  return 409;
end;
$$;

create function public.oficio_public(p_key text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select data from oficio_private.businesses
  where public_key = p_key and billing_status <> 'suspended';
$$;

revoke all on function public.oficio_list(uuid) from public;
revoke all on function public.oficio_create(uuid,uuid,jsonb) from public;
revoke all on function public.oficio_update(uuid,uuid,integer,text,jsonb,text) from public;
revoke all on function public.oficio_public(text) from public;

alter table oficio_private.members add column if not exists managed boolean not null default false;

create table if not exists oficio_private.invitations (
  business_id uuid not null references oficio_private.businesses(id) on delete cascade,
  email text not null,
  role text not null check (role in ('owner', 'editor', 'reader')),
  expires_at timestamptz not null default now() + interval '7 days',
  primary key (business_id, email)
);
alter table oficio_private.invitations enable row level security;
create index if not exists oficio_invitation_email on oficio_private.invitations(email);

create or replace function public.oficio_team_allowed(p_email text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from oficio_private.invitations i
    where i.email = lower(p_email) and i.expires_at > now())
  or exists (select 1 from oficio_private.members m join oficio_private.users u on u.id = m.user_id
    where m.managed and u.email_confirmed_at is not null and lower(u.email) = lower(p_email));
$$;

create or replace function public.oficio_team_claim(p_actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare confirmed_email text;
begin
  select lower(email) into confirmed_email from oficio_private.users where id = p_actor and email_confirmed_at is not null;
  if confirmed_email is null then return false; end if;
  with claimed as (
    delete from oficio_private.invitations
    where email = confirmed_email and expires_at > now()
    returning business_id, role
  )
  insert into oficio_private.members (business_id, user_id, role, managed)
    select business_id, p_actor, role, true from claimed on conflict do nothing;
  return true;
end;
$$;

create or replace function public.oficio_team(p_actor uuid, p_id uuid, p_action text, p_email text, p_role text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  editable boolean;
begin
  -- Serialize membership administration within this business.
  perform 1 from oficio_private.businesses where id = p_id for no key update;
  if not exists (select 1 from oficio_private.members where business_id = p_id and user_id = p_actor and role = 'owner') then
    return jsonb_build_object('code', 403);
  end if;

  if p_action in ('invite', 'remove') then
    if not exists (select 1 from oficio_private.businesses where id = p_id and billing_status in ('pilot', 'active')) then
      return jsonb_build_object('code', 403);
    end if;
    if p_email is null or length(p_email) > 254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      return jsonb_build_object('code', 422);
    end if;
    p_email := lower(trim(p_email));
    -- Lock a pending invitation before looking up membership, in case it is being claimed.
    perform 1 from oficio_private.invitations where business_id = p_id and email = p_email for update;
    select id into target from oficio_private.users where lower(email) = p_email and email_confirmed_at is not null limit 1;
    select managed into editable from oficio_private.members where business_id = p_id and user_id = target;
    if target = p_actor or editable is false then return jsonb_build_object('code', 409); end if;

    if p_action = 'remove' then
      delete from oficio_private.invitations where business_id = p_id and email = p_email;
      delete from oficio_private.members where business_id = p_id and user_id = target and managed;
    else
      if p_role is null or p_role not in ('owner', 'editor', 'reader') then return jsonb_build_object('code', 422); end if;
      if editable is null and not exists (select 1 from oficio_private.invitations where business_id = p_id and email = p_email) and
         (select count(*) from oficio_private.members where business_id = p_id) +
         (select count(*) from oficio_private.invitations where business_id = p_id and expires_at > now()) >= 50 then
        return jsonb_build_object('code', 409);
      end if;
      if target is null then
        insert into oficio_private.invitations (business_id, email, role) values (p_id, p_email, p_role)
        on conflict (business_id, email) do update set role = excluded.role, expires_at = excluded.expires_at;
      else
        delete from oficio_private.invitations where business_id = p_id and email = p_email;
        insert into oficio_private.members (business_id, user_id, role, managed) values (p_id, target, p_role, true)
        on conflict (business_id, user_id) do update set role = excluded.role where oficio_private.members.managed;
      end if;
    end if;
  elsif p_action <> 'list' then
    return jsonb_build_object('code', 422);
  end if;

  return jsonb_build_object('code', 200, 'members', (
    select coalesce(jsonb_agg(to_jsonb(team) order by team.email), '[]'::jsonb) from (
      select lower(u.email) as email, m.role, 'active' as status, (m.managed and m.user_id <> p_actor) as editable
      from oficio_private.members m join oficio_private.users u on u.id = m.user_id
      where m.business_id = p_id and u.email is not null
      union all
      select i.email, i.role, case when i.expires_at > now() then 'pending' else 'expired' end, true
      from oficio_private.invitations i where i.business_id = p_id
    ) team
  ));
end;
$$;

revoke all on function public.oficio_team_allowed(text), public.oficio_team_claim(uuid),
  public.oficio_team(uuid,uuid,text,text,text) from public;

commit;
