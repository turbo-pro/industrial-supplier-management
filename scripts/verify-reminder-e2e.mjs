#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, mkdtempSync, mkdirSync, readFileSync, existsSync, writeFileSync, rmSync, copyFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { get as httpsGet } from 'node:https';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
if(process.argv.slice(2).length>1 || process.argv.slice(2).some(arg=>!['--platform-branding','--dictionaries','--subscription-access','--tenant-support','--support-session','--support-workspace','--support-workspace-proxy','--support-requests','--subscription-assignment','--supplier-quota','--package-authoring','--tenant-create','--project-entry','--supplier-form','--site-project','--site-context','--site-preference','--site-upgrade','--site-initialization','--iam-batch-roles','--portal','--portal-management','--portal-exit','--portal-password','--portal-recovery','--portal-changes','--portal-certificates','--portal-submissions'].includes(arg)))
  throw new Error('Usage: node scripts/verify-reminder-e2e.mjs [--platform-branding | --dictionaries | --subscription-access | --tenant-support | --support-session | --support-workspace | --support-workspace-proxy | --support-requests | --subscription-assignment | --supplier-quota | --package-authoring | --tenant-create | --project-entry | --supplier-form | --site-project | --site-context | --site-preference | --site-upgrade | --site-initialization | --iam-batch-roles | --portal | --portal-management | --portal-exit | --portal-password | --portal-recovery | --portal-changes | --portal-certificates | --portal-submissions]');
const platformBranding=process.argv.includes('--platform-branding');
const dictionaries = process.argv.includes('--dictionaries');
const subscriptionAccess = process.argv.includes('--subscription-access');
const workspaceProxy = process.argv.includes('--support-workspace-proxy');
const supportWorkspace = workspaceProxy || process.argv.includes('--support-workspace');
const supportSession = process.argv.includes('--support-session');
const tenantSupport = supportWorkspace || supportSession || process.argv.includes('--tenant-support');
const supportRequests = process.argv.includes('--support-requests');
const subscriptionAssignment = process.argv.includes('--subscription-assignment');
const supplierQuota = process.argv.includes('--supplier-quota');
const packageAuthoring = process.argv.includes('--package-authoring');
const tenantCreate = process.argv.includes('--tenant-create');
const projectEntry = process.argv.includes('--project-entry');
const supplierForm = process.argv.includes('--supplier-form');
const siteProject = process.argv.includes('--site-project');
const siteContext = process.argv.includes('--site-context');
const sitePreference = process.argv.includes('--site-preference');
const siteUpgrade = process.argv.includes('--site-upgrade');
const siteInitialization = process.argv.includes('--site-initialization');
const batchRoles = process.argv.includes('--iam-batch-roles');
const submissions = process.argv.includes('--portal-submissions');
const certificates = process.argv.includes('--portal-certificates');
const changes = process.argv.includes('--portal-changes');
const recovery = process.argv.includes('--portal-recovery');
const password = process.argv.includes('--portal-password');
const exit = process.argv.includes('--portal-exit');
const management = process.argv.includes('--portal-management') || exit || recovery || changes || submissions;
const portal = process.argv.includes('--portal') || management || password || certificates;
const scenario = supplierForm ? 'supplier-form' : platformBranding ? 'platform-branding' : dictionaries ? 'dictionaries' : subscriptionAccess ? 'subscription-access' : workspaceProxy ? 'support-workspace-proxy' : supportWorkspace ? 'support-workspace' : supportSession ? 'support-session' : tenantSupport ? 'tenant-support' : supportRequests ? 'support-requests' : subscriptionAssignment ? 'subscription-assignment' : supplierQuota ? 'supplier-quota' : packageAuthoring ? 'package-authoring' : tenantCreate ? 'tenant-create' : projectEntry ? 'project-entry' : siteProject ? 'site-project' : siteContext ? 'site-context' : sitePreference ? 'site-preference' : siteUpgrade ? 'site-upgrade' : siteInitialization ? 'site-initialization' : batchRoles ? 'iam-batch-roles' : submissions ? 'portal-submissions' : certificates ? 'portal-certificates' : changes ? 'portal-changes' : recovery ? 'portal-recovery' : password ? 'portal-password' : exit ? 'portal-exit' : management ? 'portal-management' : portal ? 'portal' : 'reminder';
const fixture = supplierForm ? 'SupplierFormBrowserFixture#publishAndCreateSupplier' : platformBranding ? 'PlatformBrandingBrowserFixture#servePlatformBranding' : dictionaries ? 'TenantDictionaryBrowserFixture#serveTwoTenantDictionaryInheritance' : subscriptionAccess ? 'SubscriptionAccessImpactBrowserFixture#serveMenuDowngradeAndRestoration' : supportWorkspace ? 'SupportWorkspaceBrowserFixture#serveTenantConsentAndVerifyNoBusinessSession' : supportSession ? 'SupportSessionBrowserFixture#serveTenantConsentAndVerifyNoBusinessSession' : tenantSupport ? 'TenantSupportBrowserFixture#serveTenantConsentAndVerifyNoBusinessSession' : supportRequests ? 'SupportRequestBrowserFixture' : subscriptionAssignment ? 'SubscriptionAssignmentBrowserFixture' : supplierQuota ? 'SupplierQuotaBrowserFixture' : packageAuthoring ? 'PackageAuthoringBrowserFixture' : tenantCreate ? 'TenantCreationBrowserFixture' : projectEntry ? 'ProjectEntryBrowserFixture' : siteProject ? 'SiteProjectBrowserFixture' : siteContext ? 'SiteContextBrowserFixture' : sitePreference ? 'SitePreferenceBrowserFixture' : siteUpgrade ? 'SiteUpgradeBrowserFixture' : siteInitialization ? 'SiteInitializationBrowserFixture' : batchRoles ? 'IamBatchRolesBrowserFixture' : portal ? 'PortalBrowserFixture' : 'ConsoleReminderBrowserFixture';
const control = mkdtempSync(join(tmpdir(), portal ? 'ism-portal-e2e-' : 'ism-reminder-e2e-'));
const artifacts = join(root, 'output/playwright', `${scenario}-e2e-${Date.now()}`);
mkdirSync(artifacts, { recursive: true });
const children = [];
let interrupted = false;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function start(name, command, args, env = {}, cwd = root) {
  const log = createWriteStream(join(artifacts, `${name}.log`));
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
  const entry = { name, child, done: false, code: null, error: null };
  entry.closed = new Promise(resolve => {
    child.on('error', error => { entry.error = error; });
    child.on('close', code => { entry.done = true; entry.code = code; log.end(); resolve(); });
  });
  children.push(entry);
  return entry;
}
function backendJavaEnv() {
  if (process.env.JAVA_HOME || process.platform !== 'darwin') return {};
  const java = spawnSync('java', ['-version'], { encoding: 'utf8' });
  const version = /version "(?:1\.)?(\d+)/.exec(java.stderr ?? '');
  if (version && Number(version[1]) >= 17) return {};
  const detected = spawnSync('/usr/libexec/java_home', ['-v', '17+'], { encoding: 'utf8' });
  const home = detected.stdout?.trim();
  return detected.status === 0 && home ? { JAVA_HOME: home } : {};
}

function signal(entry, signal) {
  // Every child has a newly-created process group; never signal another checkout's services.
  if (!entry.done && entry.child.pid) try { process.kill(-entry.child.pid, signal); } catch (error) { if (error.code !== 'ESRCH') throw error; }
}
function ensureRunning(entry) {
  if (interrupted) throw new Error('Interrupted');
  if (entry.done) throw new Error(`${entry.name} exited early (${entry.error?.message ?? entry.code}); see ${artifacts}`);
}
async function until(predicate, entry, timeout) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    ensureRunning(entry);
    if (await predicate()) return;
    await sleep(250);
  }
  throw new Error(`${entry.name} readiness timed out; see ${artifacts}`);
}
async function waitExit(entry, timeout) {
  const deadline = Date.now() + timeout;
  while (!entry.done && Date.now() < deadline) {
    if (interrupted) throw new Error('Interrupted');
    await sleep(250);
  }
  if (!entry.done || entry.code !== 0) throw new Error(`${entry.name} failed (${entry.error?.message ?? entry.code ?? 'timeout'}); see ${artifacts}`);
}
async function unusedPort() {
  const server = createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
function probeTls(url, ca) {
  return new Promise((resolve, reject) => {
    const request = httpsGet(url, { ca, timeout: 3000 }, response => {
      response.resume();
      resolve({ status: response.statusCode, headers: response.headers });
    });
    request.on('timeout', () => request.destroy(new Error('TLS probe timed out')));
    request.on('error', reject);
  });
}
async function serveWorkspaceProxy(frontendUrl, adminUrl, target) {
  const snapshot = join(control, 'frontend-source');
  mkdirSync(snapshot);
  const archive = join(control, 'source.tar');
  await waitExit(start('snapshot', 'git', ['archive', '--format=tar', '-o', archive, 'HEAD']), 30_000);
  await waitExit(start('extract', 'tar', ['-xf', archive, '-C', snapshot]), 30_000);
  for (const relative of ['node_modules','frontend/apps/admin/node_modules','frontend/apps/console/node_modules','frontend/packages/api-client/node_modules']) {
    symlinkSync(join(root, relative), join(snapshot, relative), 'dir');
  }
  await waitExit(start('console-build','corepack',['pnpm','--filter','@ism/console','build'],
    { VITE_ISM_SUPPORT_ADMIN_ORIGIN: adminUrl },snapshot),120_000);
  await waitExit(start('admin-build','corepack',['pnpm','--filter','@ism/admin','build'],
    { VITE_ISM_SUPPORT_CONSOLE_ORIGIN: frontendUrl },snapshot),120_000);
  if (!existsSync(join(snapshot,'frontend/apps/admin/dist/support-workspace.html'))) throw Error('Independent HTML missing from admin dist');
  const cert = join(control, 'localhost.crt'), key = join(control, 'localhost.key');
  await waitExit(start('tls-cert','openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert]),30_000);
  const quote = value => '"' + value.replaceAll('\\','\\\\').replaceAll('"','\\"') + '"';
  const values = { CONSOLE_LISTEN: '127.0.0.1:' + new URL(frontendUrl).port, ADMIN_LISTEN: '127.0.0.1:' + new URL(adminUrl).port,
    CONSOLE_HOST: '127.0.0.1', ADMIN_HOST: '127.0.0.1',
    CONSOLE_CERT: quote(cert), ADMIN_CERT: quote(cert), CONSOLE_KEY: quote(key), ADMIN_KEY: quote(key),
    CONSOLE_ROOT: quote(join(snapshot,'frontend/apps/console/dist')), ADMIN_ROOT: quote(join(snapshot,'frontend/apps/admin/dist')),
    BACKEND_URL: target };
  const servers = readFileSync(join(root,'deploy/nginx/support-workspace.servers.conf.template'),'utf8')
    .replace(/@([A-Z_]+)@/g, (_,key) => {
      if (!(key in values)) throw Error('Unknown proxy substitution: '+key);
      return values[key];
    });
  const config = join(control, 'nginx.conf');
  writeFileSync(config,`pid ${quote(join(control,'nginx.pid'))};
lock_file ${quote(join(control,'nginx.lock'))};
error_log stderr warn;
events {}
http {
  access_log off;
  client_body_temp_path ${quote(join(control,'client-body'))};
  proxy_temp_path ${quote(join(control,'proxy-temp'))};
  fastcgi_temp_path ${quote(join(control,'fastcgi-temp'))};
  uwsgi_temp_path ${quote(join(control,'uwsgi-temp'))};
  scgi_temp_path ${quote(join(control,'scgi-temp'))};
  types { text/html html; text/css css; application/javascript js; application/json json; image/svg+xml svg; }
  ${servers}
}
`);
  const nginx = start('nginx','nginx',['-p',control+'/', '-c',config, '-e','stderr', '-g','daemon off;']);
  const ca = readFileSync(cert);
  await until(async () => { try { return (await probeTls(frontendUrl,ca)).status === 200; } catch { return false; } },nginx,30_000);
  const console = await probeTls(frontendUrl,ca);
  const admin = await probeTls(adminUrl+'/support-workspace.html',ca);
  const missing = await probeTls(adminUrl+'/assets/missing-workspace.js',ca);
  if (console.headers['cross-origin-opener-policy'] !== 'same-origin-allow-popups'
      || admin.status !== 200 || admin.headers['cross-origin-opener-policy'] !== 'unsafe-none'
      || admin.headers['referrer-policy'] !== 'no-referrer' || missing.status !== 404) throw Error('Proxy routing or isolation headers differ');
  writeFileSync(join(artifacts,'proxy-assertions.txt'),'Pinned local TLS, Console opener policy, Admin HTML/opener/referrer policy, and asset 404 verified.\n');
}
process.on('SIGINT', () => { interrupted = true; });
process.on('SIGTERM', () => { interrupted = true; });
try {
  console.log(`[artifacts] ${artifacts}`);
  const backend = start('backend', join(root, 'mvnw'), ['--batch-mode', '--no-transfer-progress', '-q', '-pl', 'backend/ism-bootstrap', '-am',
    '-Pintegration-test', `-Dit.test=${fixture}`, '-Dism.browser.recovery=true', `-Dism.browser.portal-management=${management}`, `-Dism.browser.portal-exit=${exit}`,
    `-Dism.browser.portal-password=${password}`, `-Dism.browser.portal-recovery=${recovery}`, `-Dism.browser.portal-changes=${changes}`, `-Dism.browser.portal-certificates=${certificates}`, `-Dism.browser.portal-submissions=${submissions}`, `-Dism.browser.fixture-dir=${control}`, '-Dfailsafe.failIfNoSpecifiedTests=false', 'verify'], backendJavaEnv());
  await until(() => existsSync(join(control, 'ready')), backend, 360_000);
  const target = readFileSync(join(control, 'ready'), 'utf8').trim();
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(target)) throw new Error('Invalid isolated backend URL');
  console.log('[ready] isolated backend');
  const port = await unusedPort();
  const protocol = workspaceProxy ? 'https' : 'http';
  const frontendUrl = `${protocol}://127.0.0.1:${port}`;
  const adminUrl = management||tenantCreate||tenantSupport||subscriptionAccess ? `${protocol}://127.0.0.1:${await unusedPort()}` : '';
  if (workspaceProxy) await serveWorkspaceProxy(frontendUrl, adminUrl, target);
  else {
    const frontend = start('frontend', 'corepack', ['pnpm', '--filter', (supplierForm || dictionaries || batchRoles || sitePreference || siteContext || siteProject || projectEntry) ? '@ism/admin' : portal ? '@ism/portal' : '@ism/console', 'dev', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
      (supplierForm || dictionaries || batchRoles || sitePreference || siteContext || siteProject || projectEntry) ? { ISM_DEV_API_TARGET: target } : portal ? { ISM_PORTAL_API_TARGET: target } : { ISM_CONSOLE_API_TARGET: target, ...(supportWorkspace ? { VITE_ISM_SUPPORT_ADMIN_ORIGIN: adminUrl } : {}) });
    await until(async () => { try { return (await fetch(frontendUrl, { signal: AbortSignal.timeout(1000) })).ok; } catch { return false; } }, frontend, 60_000);
    ensureRunning(backend);
    if(adminUrl){
      const admin = start('admin-frontend', 'corepack', ['pnpm','--filter','@ism/admin','dev','--host','127.0.0.1','--port',new URL(adminUrl).port,'--strictPort'], { ISM_DEV_API_TARGET: target, ...(supportWorkspace ? { VITE_ISM_SUPPORT_CONSOLE_ORIGIN: frontendUrl } : {}) });
      await until(async () => {try{return (await fetch(adminUrl,{signal:AbortSignal.timeout(1000)})).ok;}catch{return false;}},admin,60_000);
    }
  }
  console.log(`[run] real browser scenario: ${scenario}`);
  const browser = supplierForm ? start('browser',process.execPath,['scripts/verify-supplier-form-browser.mjs',control,frontendUrl]) : platformBranding ? start('browser',process.execPath,['scripts/verify-platform-branding-browser.mjs',control,frontendUrl]) : dictionaries ? start('browser',process.execPath,['scripts/verify-dictionaries-browser.mjs',control,frontendUrl]) : subscriptionAccess ? start('browser',process.execPath,['scripts/verify-subscription-access-browser.mjs',control,frontendUrl,adminUrl,target]) : tenantSupport ? start('browser',process.execPath,['scripts/verify-tenant-support-browser.mjs',control,frontendUrl,adminUrl,target]) : supportRequests ? start('browser',process.execPath,['scripts/verify-support-requests-browser.mjs',control,frontendUrl,target]) : subscriptionAssignment ? start('browser',process.execPath,['scripts/verify-subscription-assignment-browser.mjs',control,frontendUrl,target]) : supplierQuota ? start('browser',process.execPath,['scripts/verify-supplier-quota-browser.mjs',control,frontendUrl,target]) : packageAuthoring ? start('browser',process.execPath,['scripts/verify-package-authoring-browser.mjs',control,frontendUrl]) : tenantCreate ? start('browser',process.execPath,['scripts/verify-tenant-create-browser.mjs',control,frontendUrl,adminUrl]) : projectEntry ? start('browser',process.execPath,['scripts/verify-project-entry-browser.mjs',control,frontendUrl]) : siteProject ? start('browser',process.execPath,['scripts/verify-site-project-browser.mjs',control,frontendUrl]) : siteContext ? start('browser',process.execPath,['scripts/verify-site-context-browser.mjs',control,frontendUrl]) : sitePreference ? start('browser',process.execPath,['scripts/verify-site-preference-browser.mjs',control,frontendUrl]) : siteUpgrade ? start('browser',process.execPath,['scripts/verify-site-upgrade-browser.mjs',control,frontendUrl]) : siteInitialization ? start('browser',process.execPath,['scripts/verify-site-initialization-browser.mjs',control,frontendUrl]) : batchRoles ? start('browser',process.execPath,['scripts/verify-iam-batch-roles-browser.mjs',control,frontendUrl]) : portal
    ? start('browser', process.execPath, ['scripts/verify-portal-browser.mjs', control, frontendUrl, adminUrl, submissions ? 'submissions' : certificates ? 'certificates' : changes ? 'changes' : recovery ? 'recovery' : password ? 'password' : exit ? 'exit' : 'management'])
    : start('browser', 'bash', ['scripts/verify-reminder-browser.sh', control, frontendUrl]);
  // Submissions has a 240-second browser command plus login and teardown.
  await waitExit(browser, submissions ? 270_000 : 180_000);
  await waitExit(backend, 60_000);
  const report = join(root, `backend/ism-bootstrap/target/failsafe-reports/io.github.turbopro.ism.bootstrap.${fixture.split('#')[0]}.txt`);
  const summary = readFileSync(report, 'utf8');
  if (!/Tests run: 1, Failures: 0, Errors: 0, Skipped: 0/.test(summary)) throw new Error('Fixture report is not a clean pass');
  copyFileSync(report, join(artifacts, 'database-assertions.txt'));
  console.log('[pass] browser assertions and final isolated database assertions passed');
} catch (error) {
  console.error(`[fail] ${error.message}`);
  process.exitCode = 1;
} finally {
  writeFileSync(join(control, 'abort'), 'stop');
  // Stop browser/frontend immediately; let the fixture observe abort and close Testcontainers first.
  for (const entry of children.filter(e => e.name !== 'backend')) signal(entry, 'SIGTERM');
  const backend = children.find(e => e.name === 'backend');
  if (backend && !backend.done) await Promise.race([backend.closed, sleep(30_000)]);
  for (const entry of children) signal(entry, 'SIGTERM');
  await Promise.race([Promise.all(children.map(e => e.closed)), sleep(10_000)]);
  for (const entry of children) signal(entry, 'SIGKILL');
  await Promise.all(children.map(e => e.closed));
  // Only this mkdtemp-owned directory is removed; logs and screenshots remain in ignored output/.
  rmSync(control, { recursive: true, force: true });
}
