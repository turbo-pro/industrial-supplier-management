import { spawnSync } from 'node:child_process';

export function backendJavaEnv() {
  if (process.env.JAVA_HOME || process.platform !== 'darwin') return {};
  const java = spawnSync('java', ['-version'], { encoding: 'utf8' });
  const version = /version "(?:1\.)?(\d+)/.exec(java.stderr ?? '');
  if (version && Number(version[1]) >= 17) return {};
  const detected = spawnSync('/usr/libexec/java_home', ['-v', '17+'], { encoding: 'utf8' });
  const home = detected.stdout?.trim();
  return detected.status === 0 && home ? { JAVA_HOME: home } : {};
}
