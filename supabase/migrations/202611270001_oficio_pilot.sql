begin;

create schema if not exists oficio_private;
revoke all on schema oficio_private from public, anon, authenticated;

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
  user_id uuid not null references auth.users(id) on delete cascade,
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
  if p_actor is null or not exists (select 1 from auth.users where id = p_actor and email_confirmed_at is not null) then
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

revoke all on function public.oficio_list(uuid) from public, anon, authenticated;
revoke all on function public.oficio_create(uuid,uuid,jsonb) from public, anon, authenticated;
revoke all on function public.oficio_update(uuid,uuid,integer,text,jsonb,text) from public, anon, authenticated;
revoke all on function public.oficio_public(text) from public, anon, authenticated;
grant execute on function public.oficio_list(uuid) to service_role;
grant execute on function public.oficio_create(uuid,uuid,jsonb) to service_role;
grant execute on function public.oficio_update(uuid,uuid,integer,text,jsonb,text) to service_role;
grant execute on function public.oficio_public(text) to service_role;
commit;
