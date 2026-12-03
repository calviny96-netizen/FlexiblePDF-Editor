const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');

const LOG_TAIL_BYTES = 200_000;
const STALE_STARTING_MS = 10_000;
const ANSI_RE = /\x1b\[[0-9;?]*[A-Za-z]/g;

// Only forward runtime/deploy env vars to deploy.sh (never FLEX_DEPLOY_SECRET).
const PASSED_ENV = [
  'HOME',
  'PATH',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'PM2_HOME',
  'NVM_DIR',
  'FLEX_DEPLOY_APP_DIR',
  'FLEX_DEPLOY_REMOTE',
  'FLEX_DEPLOY_BRANCH',
  'FLEX_DEPLOY_PM2_NAME',
  'FLEX_DEPLOY_HEALTH_URL',
];

// Orphaned runner: writes its own PID to lockFile, cleans up lockFile on exit,
// runs deploy.sh into logFile, and records exit code into exitFile.
const RUNNER =
  'echo $$ >"$4"; trap \'rm -f "$4"\' EXIT; bash "$1" </dev/null >"$2" 2>&1; rc=$?; echo "$rc" >"$3"; exit "$rc"';

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

function statMtimeIso(filePath) {
  try {
    return fs.statSync(filePath).mtime.toISOString();
  } catch {
    return null;
  }
}

function createDeployService(options = {}) {
  const env = options.env || process.env;
  const repoDir = options.repoDir || __dirname;

  function getSecret() {
    return String(env.FLEX_DEPLOY_SECRET || '').trim();
  }

  function getScriptPath() {
    const configured = String(env.FLEX_DEPLOY_SCRIPT || '').trim();
    const candidate = configured || path.join(repoDir, 'deploy.sh');
    try {
      return fs.statSync(candidate).isFile() ? candidate : null;
    } catch {
      return null;
    }
  }

  function getStateDir(script) {
    const configured = String(env.FLEX_DEPLOY_STATE_DIR || '').trim();
    return configured || path.join(path.dirname(script), 'data', 'deploy');
  }

  function isEnabled() {
    return Boolean(getSecret() && getScriptPath());
  }

  function verifyRequest(req) {
    const expected = getSecret();
    if (!expected) return false;
    const authHeader = String(req.headers.authorization || '').trim();
    let token = '';
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.headers['x-deploy-secret']) {
      token = String(req.headers['x-deploy-secret']).trim();
    }
    if (!token) return false;
    return crypto.timingSafeEqual(sha256(token), sha256(expected));
  }

  function isLockActive(lockPath) {
    let raw = '';
    let stat = null;
    try {
      stat = fs.statSync(lockPath);
      raw = fs.readFileSync(lockPath, 'utf8').trim();
    } catch {
      return false;
    }
    if (!raw || raw === 'starting') {
      return Date.now() - stat.mtimeMs < STALE_STARTING_MS;
    }
    const pid = Number(raw);
    return isPidAlive(pid);
  }

  function readLog(folder) {
    const logPath = path.join(folder, 'deploy.log');
    try {
      const stat = fs.statSync(logPath);
      const start = Math.max(0, stat.size - LOG_TAIL_BYTES);
      const length = stat.size - start;
      if (length <= 0) return '';
      const fd = fs.openSync(logPath, 'r');
      try {
        const buf = Buffer.alloc(length);
        fs.readSync(fd, buf, 0, length, start);
        return buf.toString('utf8').replace(ANSI_RE, '');
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return '';
    }
  }

  function readCommit(dir) {
    try {
      const out = execFileSync('git', ['-C', dir, 'log', '-1', '--format=%h%x00%s%x00%cI'], {
        encoding: 'utf8',
        timeout: 5000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      const parts = out.split('\0');
      if (parts.length !== 3) return null;
      return { sha: parts[0], subject: parts[1], date: parts[2] };
    } catch {
      return null;
    }
  }

  function readBranch(dir) {
    try {
      return execFileSync('git', ['-C', dir, 'branch', '--show-current'], {
        encoding: 'utf8',
        timeout: 5000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim() || null;
    } catch {
      return null;
    }
  }

  function getStatus() {
    const script = getScriptPath();
    if (!script || !getSecret()) {
      return { enabled: false };
    }
    const folder = getStateDir(script);
    const lockPath = path.join(folder, 'deploy.lock');
    const startedPath = path.join(folder, 'deploy.started');
    const exitPath = path.join(folder, 'deploy.exit');

    const startedAt = statMtimeIso(startedPath);
    let exitCode = null;
    let state = 'idle';

    if (isLockActive(lockPath)) {
      state = 'running';
    } else if (startedAt) {
      try {
        const parsed = Number(fs.readFileSync(exitPath, 'utf8').trim());
        if (Number.isInteger(parsed)) exitCode = parsed;
      } catch {
        // Started but never wrote exit code (process killed or server crashed mid-deploy).
      }
      state = exitCode === 0 ? 'success' : 'failed';
    }

    const dir = path.dirname(script);
    return {
      enabled: true,
      branch: readBranch(dir),
      status: state,
      exit_code: exitCode,
      started_at: startedAt,
      finished_at: state === 'running' ? null : statMtimeIso(exitPath),
      commit: readCommit(dir),
      log: readLog(folder),
    };
  }

  function acquireLock(lockPath) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const fd = fs.openSync(lockPath, 'wx');
        try {
          fs.writeFileSync(fd, 'starting\n');
        } finally {
          fs.closeSync(fd);
        }
        return true;
      } catch (err) {
        if (!err || err.code !== 'EEXIST') throw err;
        if (isLockActive(lockPath)) return false;
        try {
          fs.unlinkSync(lockPath);
        } catch {
          // Another process may have already cleaned it up.
        }
      }
    }
    return false;
  }

  function start() {
    const script = getScriptPath();
    if (!script || !getSecret()) {
      return { ok: false, statusCode: 404, message: 'Deploy dari dashboard belum diaktifkan di server ini.' };
    }
    const folder = getStateDir(script);
    fs.mkdirSync(folder, { recursive: true });

    const lockPath = path.join(folder, 'deploy.lock');
    if (!acquireLock(lockPath)) {
      return { ok: false, statusCode: 409, message: 'Proses deploy lain masih berjalan.' };
    }

    const logPath = path.join(folder, 'deploy.log');
    const exitPath = path.join(folder, 'deploy.exit');
    const startedPath = path.join(folder, 'deploy.started');

    try {
      fs.rmSync(exitPath, { force: true });
      fs.writeFileSync(logPath, '');
      fs.writeFileSync(startedPath, '');

      const childEnv = { GIT_TERMINAL_PROMPT: '0' };
      for (const key of PASSED_ENV) {
        if (env[key]) childEnv[key] = env[key];
      }

      const child = spawn('bash', ['-c', RUNNER, 'flex-deploy', script, logPath, exitPath, lockPath], {
        cwd: path.dirname(script),
        env: childEnv,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
    } catch (err) {
      fs.rmSync(lockPath, { force: true });
      return { ok: false, statusCode: 500, message: err.message || 'Gagal memulai proses deploy.' };
    }

    return { ok: true, statusCode: 202, data: getStatus() };
  }

  return { isEnabled, verifyRequest, getStatus, start };
}

module.exports = {
  ...createDeployService(),
  createDeployService,
};
