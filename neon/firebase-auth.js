const response = (status, body) => ({ status, ok: status < 300, json: async () => body });

export function createFirebaseAuth({ admin, apiKey, repository, fetcher = fetch }) {
  async function call(operation, payload) {
    return fetcher('https://identitytoolkit.googleapis.com/v1/accounts:' + operation + '?key=' + encodeURIComponent(apiKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
  }

  async function identity(token) {
    let claims;
    try {
      claims = await admin.verifyIdToken(token, true);
    } catch (error) {
      if (['auth/id-token-expired', 'auth/id-token-revoked', 'auth/invalid-id-token',
        'auth/argument-error', 'auth/user-disabled', 'auth/user-not-found'].includes(error.code)) return null;
      throw error;
    }
    const user = await repository.registerVerifiedIdentity(claims);
    if (!user) return null;
    return { ...user, firebaseUid: claims.uid,
      user_metadata: { full_name: claims.name },
      app_metadata: { oficio_initial_password: claims.oficio_initial_password === true } };
  }

  async function signIn({ email, password }) {
    const result = await call('signInWithPassword', { email, password, returnSecureToken: true });
    if (!result.ok) return result;
    const { idToken, expiresIn } = await result.json();
    return response(200, { user: await identity(idToken), access_token: idToken, expires_in: Number(expiresIn) });
  }

  async function upstream(path, { token, payload, method } = {}) {
    switch (path) {
      case '/auth/v1/token?grant_type=password':
        return payload.email ? signIn(payload) : response(400);
      case '/auth/v1/user':
        if (method !== 'GET') return response(400);
        {
          const user = await identity(token);
          return user ? response(200, user) : response(401);
        }
      case '/auth/v1/signup':
        {
          const result = await call('signUp', { ...payload, returnSecureToken: true });
          if (!result.ok) return result;
          const { idToken } = await result.json();
          return call('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken });
        }
      case '/auth/v1/recover':
        return call('sendOobCode', { requestType: 'PASSWORD_RESET', email: payload.email });
      case '/auth/v1/logout?scope=local':
      case '/auth/v1/logout?scope=global':
        {
          const user = await identity(token);
          if (user) await admin.revokeRefreshTokens(user.firebaseUid);
          return response(200);
        }
      default:
        return response(400);
    }
  }

  async function authAdmin(path, method, payload) {
    try {
      const uid = path.slice(1);
      if (method === 'POST' && !path) {
        const names = payload.user_metadata;
        const displayName = names?.given_name && names?.family_name
          ? [names.given_name.split(' ')[0], names.family_name.split(' ')[0]].join(' ')
          : names?.full_name;
        const user = await admin.createUser({ email: payload.email, password: payload.password,
          emailVerified: payload.email_confirm, disabled: true, ...(displayName ? { displayName } : {}) });
        try {
          await admin.setCustomUserClaims(user.uid, { oficio_initial_password: true });
          await admin.updateUser(user.uid, { disabled: false });
        } catch (error) {
          await admin.deleteUser(user.uid).catch(() => {});
          throw error;
        }
        return response(201, { id: user.uid });
      }
      if (uid && method === 'PUT') {
        const user = await admin.getUser(uid);
        await admin.updateUser(uid, { password: payload.password });
        await admin.revokeRefreshTokens(uid);
        const claims = { ...user.customClaims };
        delete claims.oficio_initial_password;
        await admin.setCustomUserClaims(uid, claims);
        return response(200);
      }
      if (uid && method === 'DELETE') {
        await admin.deleteUser(uid);
        return response(200);
      }
      return response(400);
    } catch (error) {
      if (error.code === 'auth/email-already-exists') return response(409);
      return response(502);
    }
  }

  return { upstream, authAdmin };
}
