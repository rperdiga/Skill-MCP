const LOG_LEVEL = (process.env.LOG_LEVEL || 'info').toLowerCase();

type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error';
const levelRank: Record<LogLevel, number> = { trace: 10, debug: 20, info: 30, warn: 40, error: 50 };

function shouldLog(level: LogLevel): boolean {
  const current = (levelRank as any)[LOG_LEVEL] ?? 30;
  return levelRank[level] >= current;
}

export function log(level: LogLevel, msg: string, meta?: Record<string, any>): void {
  if (!shouldLog(level)) return;
  const extra = meta ? ' ' + JSON.stringify(meta) : '';
  console.error(`[${level.toUpperCase()}] ${msg}${extra}`);
}

process.on('unhandledRejection', (reason: any) => {
  log('error', 'UnhandledRejection', { reason: String(reason) });
});
process.on('uncaughtException', (err: any) => {
  log('error', 'UncaughtException', { error: err?.message, stack: err?.stack });
});
