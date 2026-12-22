const queries = Object.freeze({
  list: ['select public.oficio_list($1::uuid) as value', ['p_actor']],
  create: ['select public.oficio_create($1::uuid, $2::uuid, $3::jsonb) as value', ['p_actor', 'p_id', 'p_data']],
  update: ['select public.oficio_update($1::uuid, $2::uuid, $3::integer, $4::text, $5::jsonb, $6::text) as value',
    ['p_actor', 'p_id', 'p_version', 'p_section', 'p_data', 'p_key']],
  public: ['select public.oficio_public($1::text) as value', ['p_key']],
  team: ['select public.oficio_team($1::uuid, $2::uuid, $3::text, $4::text, $5::text) as value',
    ['p_actor', 'p_id', 'p_action', 'p_email', 'p_role']],
  team_allowed: ['select public.oficio_team_allowed($1::text) as value', ['p_email']],
  team_claim: ['select public.oficio_team_claim($1::uuid) as value', ['p_actor']],
});

export function createNeonRepository(query) {
  async function rpc(name, payload) {
    if (!Object.hasOwn(queries, name)) throw new TypeError('Operación de datos desconocida.');
    const [statement, keys] = queries[name];
    const rows = await query(statement, keys.map(key => payload[key] ?? null));
    return rows[0]?.value ?? null;
  }

  // Pass only identity claims already verified by the Firebase Admin SDK.
  async function registerVerifiedIdentity({ uid, email, email_verified: verified }) {
    if (verified !== true || typeof uid !== 'string' || !uid || uid.length > 128 ||
        typeof email !== 'string' || !email.trim() || email.length > 254) return null;
    const address = email.trim().toLowerCase();
    const rows = await query(
      `insert into oficio_private.users (firebase_uid, email, email_confirmed_at)
       values ($1, $2, now())
       on conflict (firebase_uid) do update set email = excluded.email,
         email_confirmed_at = case when oficio_private.users.email = excluded.email
           then coalesce(oficio_private.users.email_confirmed_at, now()) else now() end
       returning id, email, email_confirmed_at`, [uid, address]);
    return rows[0] ?? null;
  }

  return { rpc, registerVerifiedIdentity };
}
