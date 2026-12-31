const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const deployScript = path.resolve(__dirname, '../../scripts/deploy-isolated-backend.sh');
const standardScript = path.resolve(__dirname, '../../../deploy-backend-marketing.sh');

function prepareRepository(context) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feedplug-build-test-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (name, contents, mode) => {
    const destination = path.join(root, name);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, contents, { mode });
  };
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });

  git('init', '--quiet');
  write('backend-marketing/Dockerfile', 'FROM scratch\n');
  write('backend-marketing/server-minimal.js', 'module.exports = "committed";\n');
  write('backend-marketing/config/runtime.js', 'module.exports = {};\n');
  write('backend-marketing/.env.production', 'FICTIVE_KEY=fake\n');
  write('backend-marketing/config/service.json', '{"fixture":"do not upload"}');
  write('backend-marketing/config/service-account-fixture.json', '{}');
  write('backend-marketing/config/config.local.js', 'module.exports = "fake";\n');
  write('backend-marketing/config/current-env.yaml', 'FIXTURE: fake\n');
  write('backend-marketing/config/identity.pem', 'fixture\n');
  write('frontend/server.js', 'module.exports = {};\n');
  write('cloudbuild-backend-marketing.yaml', 'steps: []\n');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', '-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '-m', 'Fixture');
  write('backend-marketing/server-minimal.js', 'module.exports = "dirty";\n');
  write('backend-marketing/config/untracked.js', 'module.exports = "untracked";\n');
  write('backend-marketing/scripts/deploy-isolated-backend.sh', fs.readFileSync(deployScript));
  write('deploy-backend-marketing.sh', fs.readFileSync(standardScript));
  write('cloudbuild-backend-marketing.yaml', 'steps: [local-uncommitted]\n');
  write('bin/gcloud', `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const record = { args };
if (args[0] === 'builds') {
  record.files = fs.readdirSync(args[2], { recursive: true }).sort();
  record.entry = fs.readFileSync(path.join(args[2], 'server-minimal.js'), 'utf8');
  const configArg = args.find(arg => arg.startsWith('--config='));
  if (configArg) record.config = JSON.parse(fs.readFileSync(configArg.slice('--config='.length), 'utf8'));
}
fs.appendFileSync(process.env.QA_TRACE, JSON.stringify(record) + '\\n');
`, 0o700);

  const trace = path.join(root, 'trace.jsonl');
  const env = {
    PATH: `${path.join(root, 'bin')}:${process.env.PATH}`,
    HOME: root,
    QA_TRACE: trace,
    PROJECT_ID: 'feedplug-test',
    REGION: 'europe-west1',
    IMAGE_REPOSITORY: 'europe-west1-docker.pkg.dev/feedplug-test/qa',
    SERVICE: 'qa-backend',
    CONTAINER: 'backend',
  };
  return {
    runStandard: () => spawnSync('bash', ['deploy-backend-marketing.sh'], { cwd: root, env, encoding: 'utf8' }),
    run: (mode, overrides) => spawnSync('bash', ['backend-marketing/scripts/deploy-isolated-backend.sh', mode], {
      cwd: root, env: { ...env, ...overrides }, encoding: 'utf8',
    }),
    calls: () => fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [],
  };
}

test('standard deployment builds the filtered commit and updates only the production image at zero traffic', context => {
  const repository = prepareRepository(context);
  const result = repository.runStandard();
  assert.equal(result.status, 0, result.stderr);
  const [build, deploy, ...otherCalls] = repository.calls();
  assert.deepEqual(otherCalls, []);
  assert(build.args.includes('--project=feedplug-prod'));
  assert(build.args.includes('--region=europe-west1'));
  assert(build.args.includes('--service-account=projects/feedplug-prod/serviceAccounts/feedplug-build-publisher@feedplug-prod.iam.gserviceaccount.com'));
  const [image] = build.config.images;
  assert.match(image, /^gcr\.io\/feedplug-prod\/feedplug-backend-marketing:[a-f0-9]{12}-\d{14}-[a-zA-Z0-9]+$/);
  assert.deepEqual(build.config, {
    steps: [{ name: 'gcr.io/cloud-builders/docker', args: ['build', '-t', image, '.'] }],
    images: [image],
    options: { logging: 'CLOUD_LOGGING_ONLY' },
  });
  assert.deepEqual(build.files, ['.dockerignore', '.gcloudignore', 'Dockerfile', 'config', 'config/runtime.js', 'server-minimal.js']);
  assert.equal(build.entry, 'module.exports = "committed";\n');
  assert.deepEqual(deploy.args, [
    'run', 'services', 'update', 'feedplug-backend-marketing', '--project=feedplug-prod', '--region=europe-west1',
    '--no-traffic', '--quiet', `--image=${image}`,
  ]);
});

test('refuses to direct the production pipeline to a different project', context => {
  const repository = prepareRepository(context);
  const result = repository.run('--standard');
  assert.equal(result.status, 2);
  assert.deepEqual(repository.calls(), []);
});

test('build-only sends only allowlisted files from the selected commit', context => {
  const repository = prepareRepository(context);
  const result = repository.run('--build-only');
  assert.equal(result.status, 0, result.stderr);
  const [build, ...otherCalls] = repository.calls();
  assert.deepEqual(otherCalls, []);
  assert.deepEqual(build.files, ['.dockerignore', '.gcloudignore', 'Dockerfile', 'config', 'config/runtime.js', 'server-minimal.js']);
  assert.equal(build.entry, 'module.exports = "committed";\n');
});

test('deploy changes only the image on an existing service with no traffic', context => {
  const repository = prepareRepository(context);
  const result = repository.run('--deploy');
  assert.equal(result.status, 0, result.stderr);
  const [build, deploy, ...otherCalls] = repository.calls();
  assert.deepEqual(otherCalls, []);
  assert.deepEqual(deploy.args, [
    'run', 'services', 'update', 'qa-backend', '--project=feedplug-test', '--region=europe-west1',
    '--no-traffic', '--quiet', '--container=backend', build.args.find(arg => arg.startsWith('--tag=')).replace('--tag=', '--image='),
  ]);
});

test('refuses to build to a repository outside the chosen project', context => {
  const repository = prepareRepository(context);
  const result = repository.run('--build-only', { IMAGE_REPOSITORY: 'europe-west1-docker.pkg.dev/other-project/qa' });
  assert.equal(result.status, 2);
  assert.deepEqual(repository.calls(), []);
});

test('rejects a Cloud Build identity from a different project', context => {
  const repository = prepareRepository(context);
  const result = repository.run('--build-only', { BUILD_SERVICE_ACCOUNT: 'builder@other-project.iam.gserviceaccount.com' });
  assert.equal(result.status, 2);
  assert.deepEqual(repository.calls(), []);
});
