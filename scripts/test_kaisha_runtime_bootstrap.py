#!/usr/bin/env python3
"""Exercise deployment orchestration without touching a real Docker daemon."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
DOCKER = r'''#!/usr/bin/env python3
import json, os, pathlib, sys
a = sys.argv[1:]
state_path = pathlib.Path(os.environ['TEST_STATE'])
s = json.loads(state_path.read_text())
with open(os.environ['TEST_LOG'], 'a') as log:
    log.write(json.dumps(a) + '\n')
def save(): state_path.write_text(json.dumps(s))
if a[:2] == ['context', 'show']: print('default')
elif a[:2] == ['buildx', 'inspect']: print('Driver: '+os.environ.get('TEST_BUILDER_DRIVER', 'docker'))
elif a[0] == 'info': pass
elif a[:2] == ['volume', 'inspect']: pass
elif a[:2] == ['image', 'inspect']:
    image = s.get(a[-1])
    if not image: sys.exit(1)
    if '-f' in a:
        fmt = a[a.index('-f')+1]
        if 'input-hash' in fmt: print(image.get('hash', '<no value>'))
        elif 'image-id' in fmt: print(image.get('runtime', '<no value>'))
        elif 'revision' in fmt: print(image.get('revision', '<no value>'))
        elif '.Id' in fmt: print(image.get('id', ''))
elif a[0] == 'inspect':
    print('running' if '.State.Status' in a[2] else 'healthy')
elif a[0] == 'ps':
    if s.get('worker_running'): print('worker-id')
elif a[0] == 'stop': s['worker_running'] = False; save()
elif a[0] == 'rm': s['worker_running'] = False; save()
elif a[0] == 'compose':
    if 'config' in a and '--format' in a:
        tag = os.environ.get('KAISHA_RUNTIME_IMAGE', 'kaisha-runtime:latest')
        args = {'TORCH_WHEEL_INDEX_URL': os.environ.get('TORCH_WHEEL_INDEX_URL') or 'cpu', 'PRELOAD_ML_MODELS': os.environ.get('PRELOAD_ML_MODELS', 'true')}
        services = {'kaisha-runtime': {'image': tag, 'build': {'args': args}},
                    'app': {'image': 'kaisha-app:latest', 'build': {'args': {'MAM_RUNTIME_IMAGE': tag}}},
                    'oauth2-proxy': {'image': 'mam-oauth2-proxy:7.6.0-shell'}}
        if 's3-sharing' in a: services['s3-share-worker'] = {'build': {'args': {'MAM_RUNTIME_IMAGE': tag}}}
        print(json.dumps({'services': services}))
    elif 'build' in a:
        if 'kaisha-runtime' in a:
            if os.environ.get('FAIL_RUNTIME') == '1': sys.exit(9)
            h = next(v.split('=',1)[1] for v in a if v.startswith('KAISHA_RUNTIME_INPUT_HASH='))
            tag = os.environ.get('KAISHA_RUNTIME_IMAGE','kaisha-runtime:latest')
            s['build_count'] = s.get('build_count',0) + 1
            s[tag] = {'hash': h, 'id': 'sha256:'+str(s['build_count'])}
        else:
            for service,img in [('app','kaisha-app:latest'),('s3-share-worker','kaisha-s3-share-worker'),('oauth2-proxy','mam-oauth2-proxy:7.6.0-shell')]:
                if service in a:
                    s[img] = {'runtime': os.environ.get('KAISHA_RUNTIME_IMAGE_ID'), 'revision': os.environ.get('MAM_GIT_COMMIT')}
        save()
    elif 'down' in a: s['worker_running'] = False; save()
    elif 'up' in a and '--no-build' in a:
        assert 'kaisha-app:latest' in s
        assert 'mam-oauth2-proxy:7.6.0-shell' in s
        if 's3-sharing' in a: assert 'kaisha-s3-share-worker' in s; s['worker_running'] = True
        save()
else: sys.exit('Unexpected mock Docker arguments: '+str(a))
'''

GIT = '''#!/bin/sh
case "$1" in
  symbolic-ref) echo takmasakal/kaisha ;;
  rev-parse) echo "${TEST_REV:-abc123}" ;;
  diff) if [ "$2" = "--quiet" ] && [ "${TEST_SOURCE_CHANGED:-0}" = 1 ]; then
          case "$*" in *abc123*) exit 1;; esac
        fi ;;
  cat-file|ls-files) ;;
  *) exit 1 ;;
esac
'''


def main():
    with tempfile.TemporaryDirectory(prefix='kaisha-runtime-test-') as tmp:
        root = Path(tmp)
        for rel in ('deploy/mam-kaisha.sh', 'deploy/kaisha-runtime.sh', 'Dockerfile',
                    'scripts/prepare_offline_models.py'):
            target = root / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / rel, target)
        (root / 'deploy/.env.kaisha').touch()
        (root / 'deploy/secrets').mkdir()
        (root / 'deploy/secrets/s3_share_credentials_key').write_text('fixture')
        for name in ('belgelik-maintenance.sh', 'sync-postgres-password.sh',
                     'sync-keycloak-postgres-password.sh', 'keycloak-sync-defaults.sh'):
            f = root / 'deploy' / name
            f.write_text('#!/bin/sh\necho "maintenance/helper: $0 $*"\n')
            f.chmod(0o755)
        for name, source in [('docker', DOCKER), ('git', GIT)]:
            f = root / name
            f.write_text(source)
            f.chmod(0o755)
        state, log = root / 'state.json', root / 'calls.jsonl'
        state.write_text('{}')
        env = dict(os.environ, PATH=f'{root}:{os.environ["PATH"]}', DOCKER_CMD=str(root / 'docker'),
                   TEST_STATE=str(state), TEST_LOG=str(log), KAISHA_COMPOSE_OVERRIDE='')

        def run(*args, expected=None, fail=False, **extra):
            log.write_text('')
            process = subprocess.run(['bash', str(root / 'deploy/mam-kaisha.sh'), *args],
                                     env=dict(env, **extra), text=True, capture_output=True)
            if fail:
                assert process.returncode != 0, process.stdout
            else:
                assert process.returncode == 0, process.stdout + process.stderr
            calls = [json.loads(row) for row in log.read_text().splitlines()]
            builds = [a[-1] for a in calls if a[0] == 'compose' and 'build' in a]
            if expected is not None:
                assert builds == expected, (args, builds, expected, process.stdout)
            # The build-only service may never be included in the running stack.
            assert not any('up' in a and 'docker-compose.kaisha-runtime.yml' in a for a in calls)
            print('PASS', ' '.join(args), extra, builds)
            return calls

        run('up', expected=['kaisha-runtime', 'oauth2-proxy', 'app'])
        run('up', expected=[])
        saved = json.loads(state.read_text())
        del saved['kaisha-app:latest']
        state.write_text(json.dumps(saved))
        run('up', expected=['app'])
        run('up', '-s3', expected=['s3-share-worker'])
        run('up', '-s3', expected=[])
        run('restart', '-s3', expected=[])
        run('restart', expected=[])
        run('up', '-s3', expected=['s3-share-worker', 'app'], TEST_SOURCE_CHANGED='1', TEST_REV='def456')
        run('up', '-s3', expected=['kaisha-runtime', 's3-share-worker', 'app'], PRELOAD_ML_MODELS='false')
        run('up', '-s3', expected=[], PRELOAD_ML_MODELS='false')
        run('build-runtime', expected=[], PRELOAD_ML_MODELS='false')
        calls = run('build-runtime', '--force', expected=['kaisha-runtime'], PRELOAD_ML_MODELS='false')
        assert any('--no-cache' in a and '--pull' in a for a in calls)
        run('up', '-s3', expected=['s3-share-worker', 'app'], PRELOAD_ML_MODELS='false')
        calls = run('build', expected=['oauth2-proxy'], PRELOAD_ML_MODELS='false')
        assert any('build' in a and a[-2:] == ['app', 'oauth2-proxy'] for a in calls)
        calls = run('up', '-s3', expected=[], fail=True, TEST_BUILDER_DRIVER='docker-container')
        assert not any(a[0] == 'compose' and ('down' in a or 'up' in a) for a in calls)
        saved = json.loads(state.read_text())
        del saved['kaisha-runtime:latest']
        state.write_text(json.dumps(saved))
        calls = run('restart', '-s3', fail=True, expected=['kaisha-runtime'], FAIL_RUNTIME='1')
        assert not any(a[0] == 'compose' and ('down' in a or 'up' in a) for a in calls)
        run('up', '-s3', expected=['kaisha-runtime', 's3-share-worker', 'app'])
        run('up', '-s3', expected=['kaisha-runtime', 's3-share-worker', 'app'], KAISHA_RUNTIME_IMAGE='custom-runtime:local')
        run('down', expected=[])


if __name__ == '__main__':
    main()
