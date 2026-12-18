begin;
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
  or exists (select 1 from oficio_private.members m join auth.users u on u.id = m.user_id
    where m.managed and u.email_confirmed_at is not null and lower(u.email) = lower(p_email));
$$;

create or replace function public.oficio_team_claim(p_actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare confirmed_email text;
begin
  select lower(email) into confirmed_email from auth.users where id = p_actor and email_confirmed_at is not null;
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
    select id into target from auth.users where lower(email) = p_email and email_confirmed_at is not null limit 1;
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
      from oficio_private.members m join auth.users u on u.id = m.user_id
      where m.business_id = p_id and u.email is not null
      union all
      select i.email, i.role, case when i.expires_at > now() then 'pending' else 'expired' end, true
      from oficio_private.invitations i where i.business_id = p_id
    ) team
  ));
end;
$$;

revoke all on function public.oficio_team_allowed(text), public.oficio_team_claim(uuid),
  public.oficio_team(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.oficio_team_allowed(text), public.oficio_team_claim(uuid),
  public.oficio_team(uuid,uuid,text,text,text) to service_role;
commit;
