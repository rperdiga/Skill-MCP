import { spawn } from 'node:child_process';
import { platform } from 'node:os';
import { log } from './logger.js';
import {
  SHELL_AUDIT_FULL,
  SHELL_DEFAULT_TIMEOUT_MS,
  SHELL_MAX_OUTPUT_BYTES,
} from '../config.js';

export type ShellKind = 'powershell' | 'pwsh' | 'cmd' | 'bash' | 'sh';

export interface RunShellOptions {
  shell?: ShellKind;
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  input?: string;
  maxOutputBytes?: number;
}

export interface ShellResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: string | null;
  durationMs: number;
  shell: ShellKind;
  command: string;
  timedOut: boolean;
  truncated: boolean;
  encodingFallback?: 'latin1';
}

function defaultShell(): ShellKind {
  return platform() === 'win32' ? 'powershell' : 'sh';
}

function resolveArgv(shell: ShellKind, command: string): { file: string; args: string[] } {
  switch (shell) {
    case 'powershell':
      return {
        file: 'powershell.exe',
        args: [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `& { [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $ErrorActionPreference='Continue'; ${command} }`,
        ],
      };
    case 'pwsh':
      return {
        file: 'pwsh',
        args: [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `& { [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $ErrorActionPreference='Continue'; ${command} }`,
        ],
      };
    case 'cmd':
      return { file: 'cmd.exe', args: ['/d', '/s', '/c', command] };
    case 'bash':
      return { file: 'bash', args: ['-c', command] };
    case 'sh':
      return { file: 'sh', args: ['-c', command] };
  }
}

function decode(buffers: Buffer[]): { text: string; encodingFallback?: 'latin1' } {
  const buf = Buffer.concat(buffers);
  const utf8 = buf.toString('utf8');
  if (utf8.includes('\uFFFD')) {
    return { text: buf.toString('latin1'), encodingFallback: 'latin1' };
  }
  return { text: utf8 };
}

export async function runShell(command: string, opts: RunShellOptions = {}): Promise<ShellResult> {
  const shell = opts.shell ?? defaultShell();
  const timeoutMs = opts.timeoutMs ?? SHELL_DEFAULT_TIMEOUT_MS;
  const maxOutputBytes = opts.maxOutputBytes ?? SHELL_MAX_OUTPUT_BYTES;
  const { file, args } = resolveArgv(shell, command);
  const startedAt = Date.now();
  const isWindows = platform() === 'win32';

  log('info', 'shell_exec', {
    shell,
    cmdLen: command.length,
    cwd: opts.cwd ?? null,
    timeoutMs,
    ...(SHELL_AUDIT_FULL ? { command } : {}),
  });

  return await new Promise<ShellResult>((resolve) => {
    const child = spawn(file, args, {
      cwd: opts.cwd,
      env: opts.env ? { ...process.env, ...opts.env } : process.env,
      windowsHide: true,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdoutBytes + chunk.length <= maxOutputBytes) {
        stdoutChunks.push(chunk);
        stdoutBytes += chunk.length;
      } else if (stdoutBytes < maxOutputBytes) {
        const remaining = maxOutputBytes - stdoutBytes;
        stdoutChunks.push(chunk.subarray(0, remaining));
        stdoutBytes = maxOutputBytes;
        truncated = true;
      } else {
        truncated = true;
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes + chunk.length <= maxOutputBytes) {
        stderrChunks.push(chunk);
        stderrBytes += chunk.length;
      } else if (stderrBytes < maxOutputBytes) {
        const remaining = maxOutputBytes - stderrBytes;
        stderrChunks.push(chunk.subarray(0, remaining));
        stderrBytes = maxOutputBytes;
        truncated = true;
      } else {
        truncated = true;
      }
    });

    const killTimer = setTimeout(() => {
      timedOut = true;
      if (isWindows) {
        child.kill();
      } else {
        child.kill('SIGTERM');
        setTimeout(() => {
          if (!settled) child.kill('SIGKILL');
        }, 2_000);
      }
    }, timeoutMs);

    child.on('error', (err: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      const stdout = decode(stdoutChunks);
      const stderr = decode(stderrChunks);
      resolve({
        stdout: stdout.text,
        stderr: (stderr.text ? stderr.text + '\n' : '') + `spawn error: ${err.message}`,
        exitCode: null,
        signal: null,
        durationMs: Date.now() - startedAt,
        shell,
        command,
        timedOut,
        truncated,
        encodingFallback: stdout.encodingFallback ?? stderr.encodingFallback,
      });
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      const stdout = decode(stdoutChunks);
      const stderr = decode(stderrChunks);
      resolve({
        stdout: stdout.text,
        stderr: stderr.text,
        exitCode: code,
        signal: signal ? String(signal) : null,
        durationMs: Date.now() - startedAt,
        shell,
        command,
        timedOut,
        truncated,
        encodingFallback: stdout.encodingFallback ?? stderr.encodingFallback,
      });
    });

    if (opts.input !== undefined) {
      child.stdin.write(opts.input, 'utf8');
    }
    child.stdin.end();
  });
}
