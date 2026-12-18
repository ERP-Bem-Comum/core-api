import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';

import { buildApp } from '#src/shared/http/app.ts';
import {
  authHttpPlugin,
  buildAuthHttpDeps,
  makeRequireAuth,
  usersHttpPlugin,
} from '#src/modules/auth/public-api/http.ts';

import { request } from '#tests/support/http-client.ts';
type AppHandle = Awaited<ReturnType<typeof buildApp>>;

const WRITE_LIMIT = 30;

describe('HTTP-SEC-HARDENING — F5 rate-limit nas rotas de escrita de users', () => {
  let app: AppHandle;
  let shutdown: () => Promise<void>;

  before(async () => {
    const authDeps = await buildAuthHttpDeps({ driver: 'memory' });
    const requireAuth = makeRequireAuth(authDeps.verifyAccessToken);
    app = await buildApp({
      routes: [
        authHttpPlugin(authDeps),
        {
          plugin: usersHttpPlugin(
            {
              listUsers: authDeps.listUsers,
              getUser: authDeps.getUser,
              createUserByAdmin: authDeps.createUserByAdmin,
              updateUserProfile: authDeps.updateUserProfile,
              activateUser: authDeps.activateUser,
              deactivateUser: authDeps.deactivateUser,
              setProfilePhoto: authDeps.setProfilePhoto,
              removeProfilePhoto: authDeps.removeProfilePhoto,
              getProfilePhoto: authDeps.getProfilePhoto,
            },
            { requireAuth, authorize: authDeps.authorize },
          ),
          prefix: '/api/v1',
        },
      ],
    });
    shutdown = async () => {
      await app.close();
      await authDeps.shutdown();
    };
  });

  after(async () => {
    await shutdown();
  });

  it('CA5: exceder o limite de escrita em POST /api/v1/users -> 429', async () => {
    const body = { name: 'X', cpf: '52998224725', email: 'x@x.com', telephone: '15997133502' };
    let last = 0;
    for (let i = 0; i < WRITE_LIMIT + 1; i++) {
      const res = await request(app).post('/api/v1/users', { json: body });
      last = res.status;
    }
    assert.equal(last, 429);
  });
});
