const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaisha-compose-test-'));
try {
  const deploy = path.join(root, 'deploy');
  const home = path.join(root, 'home with spaces');
  const override = path.join(home, '.config', 'belgelik-oauth-tls', 'compose.override.yml');
  fs.mkdirSync(deploy);
  fs.mkdirSync(path.dirname(override), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '../deploy/mam-kaisha.sh'), path.join(deploy, 'mam-kaisha.sh'));
  fs.writeFileSync(path.join(deploy, '.env.kaisha'), '');
  const docker = path.join(root, 'mock-docker');
  fs.writeFileSync(docker, '#!/bin/sh\nprintf "%s\\n" "$@"\ncase " $* " in *" config --quiet ") exit 17;; esac\n',
    { mode: 0o700 });

  function run(args, overrideSetting) {
    const env = { ...process.env, HOME: home, DOCKER_CMD: docker, S3_SHARING_ENABLED: '' };
    delete env.KAISHA_COMPOSE_OVERRIDE;
    if (overrideSetting !== undefined) env.KAISHA_COMPOSE_OVERRIDE = overrideSetting;
    return spawnSync('bash', [path.join(deploy, 'mam-kaisha.sh'), ...args], { env, encoding: 'utf8' });
  }

  const base = ['compose', '--env-file', 'deploy/.env.kaisha', '-f', 'docker-compose.yml',
    '-f', 'docker-compose.kaisha.yml'];
  const output = (result) => result.stdout.trim().split('\n');
  const logs = ['logs', 'oauth2-proxy'];
  assert.deepEqual(output(run(logs)), [...base, 'logs', '-f', 'oauth2-proxy']);
  fs.writeFileSync(override, 'services: {}\n');
  assert.deepEqual(output(run(logs)), [...base, '-f', override, 'logs', '-f', 'oauth2-proxy']);
  assert.deepEqual(output(run(logs, '')), [...base, 'logs', '-f', 'oauth2-proxy']);

  for (const command of ['up', 'restart']) {
    const result = run([command, '-s3']);
    assert.equal(result.status, 17);
    assert.deepEqual(output(result), [...base, '-f', override, '--profile', 's3-sharing', 'config', '--quiet']);
  }

  const missing = run(['up', '-s3'], path.join(root, 'missing.yml'));
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, '');
  assert.match(missing.stderr, /override is missing, empty or unreadable/);
  console.log('Kaisha local Compose override tests passed');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
