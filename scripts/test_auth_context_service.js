const assert = require('node:assert/strict');
const { createAuthContextService } = require('../src/services/authContextService');
const service = createAuthContextService({
  resolvePermissionKeysFromPrincipals: ({ groups, roles }) => ({
    permissionKeys: roles.includes('mam-admin') ? ['admin.access'] : [],
    isSuperAdmin: groups.includes('/superadmin')
  })
});
const forged = { 'x-forwarded-user': 'admin', 'x-auth-request-user': 'admin', 'x-forwarded-groups': '/superadmin',
  authorization: 'Bearer header.' + Buffer.from(JSON.stringify({ preferred_username: 'admin', groups: ['/superadmin'] })).toString('base64url') + '.signature' };
let user = service.buildUserContextFromRequest({ headers: forged, __mamApiTokenUsername: 'admin' });
assert.equal(user.username, '');
assert.equal(user.baseIsSuperAdmin, false);
user = service.buildUserContextFromRequest({ headers: forged, __mamVerifiedAuth: { kind: 'oidc', payload: {
  sub: 'subject', preferred_username: 'member', email: 'member@example.com', name: 'Member',
  groups: ['/staff'], realm_access: { roles: ['mam-admin'] }, resource_access: { app: { roles: ['resource-role'] } }
} } });
assert.equal(user.username, 'member');
assert.equal(user.email, 'member@example.com');
assert.equal(user.displayName, 'Member');
assert.deepEqual(user.groups, ['/staff']);
assert.deepEqual(user.roles, ['mam-admin', 'resource-role']);
assert.equal(user.baseIsAdmin, true);
assert.equal(user.baseIsSuperAdmin, false);
user = service.buildUserContextFromRequest({ headers: forged, __mamVerifiedAuth: { kind: 'session', headers: {
  'x-auth-request-user': encodeURIComponent('Mehmet Erinç BAŞAR'),
  'x-auth-request-preferred-username': 'erinc', 'x-auth-request-email': 'erinc@example.com',
  'x-auth-request-groups': '/staff,/superadmin'
} } });
assert.equal(user.username, 'erinc');
assert.equal(user.displayName, 'Mehmet Erinç BAŞAR');
assert.equal(user.baseIsSuperAdmin, true);
user = service.buildUserContextFromRequest({ headers: forged, __mamVerifiedAuth: { kind: 'api-key' }, __mamApiTokenUsername: 'belgelik-api' });
assert.equal(user.username, 'belgelik-api');
assert.deepEqual(user.groups, []);
assert.deepEqual(user.roles, []);
assert.equal(service.getHeaderString({ headers: { test: 'M%C3%BCnir' } }, 'test'), 'Münir');
assert.equal(service.decodeJwtPayload('not-a-jwt'), null);
console.log('authContextService OK (verified identity only)');
