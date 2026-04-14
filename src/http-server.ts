import type { Server as HttpServer } from 'node:http';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import cors from 'cors';
import { randomUUID } from 'node:crypto';
import { URL } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import {
  ALLOWED_ORIGINS,
  BODY_LIMIT,
  HEADERS_TIMEOUT_MS,
  KEEP_ALIVE_TIMEOUT_MS,
  LISTEN_HOST,
  LISTEN_PORT,
  MCP_API_KEY,
  REQUEST_TIMEOUT_MS,
  SERVER_NAME,
  SERVER_VERSION,
  SESSION_IDLE_TIMEOUT_MS,
  SESSION_SWEEP_INTERVAL_MS,
  TRANSPORT,
  type TransportMode,
} from './config.js';
import { createMcpServer } from './server.js';
import { log } from './util/logger.js';

type StreamSessionRecord = {
  id?: string;
  createdAt: number;
  lastSeenAt: number;
  closing: boolean;
  transport: StreamableHTTPServerTransport;
  server: ReturnType<typeof createMcpServer>;
};

type SseSessionRecord = {
  id: string;
  createdAt: number;
  lastSeenAt: number;
  closing: boolean;
  transport: SSEServerTransport;
  server: ReturnType<typeof createMcpServer>;
};

export type SkillMcpHttpServerOptions = {
  apiKey?: string;
  allowedOrigins?: string[];
  bodyLimit?: string;
  host?: string;
  keepAliveTimeoutMs?: number;
  headersTimeoutMs?: number;
  port?: number;
  requestTimeoutMs?: number;
  sessionIdleTimeoutMs?: number;
  sessionSweepIntervalMs?: number;
  transportMode?: TransportMode;
};

export type SkillMcpHttpServerInstance = {
  app: Express;
  close(): Promise<void>;
  endpoints: {
    health: string;
    mcp?: string;
    messages?: string;
    sse?: string;
  };
  server: HttpServer;
};

type RuntimeOptions = Required<SkillMcpHttpServerOptions>;

function buildRuntimeOptions(
  options: SkillMcpHttpServerOptions = {},
): RuntimeOptions {
  return {
    apiKey: options.apiKey ?? MCP_API_KEY ?? '',
    allowedOrigins: options.allowedOrigins ?? ALLOWED_ORIGINS,
    bodyLimit: options.bodyLimit ?? BODY_LIMIT,
    headersTimeoutMs: options.headersTimeoutMs ?? HEADERS_TIMEOUT_MS,
    host: options.host ?? LISTEN_HOST,
    keepAliveTimeoutMs: options.keepAliveTimeoutMs ?? KEEP_ALIVE_TIMEOUT_MS,
    port: options.port ?? LISTEN_PORT,
    requestTimeoutMs: options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS,
    sessionIdleTimeoutMs: options.sessionIdleTimeoutMs ?? SESSION_IDLE_TIMEOUT_MS,
    sessionSweepIntervalMs:
      options.sessionSweepIntervalMs ?? SESSION_SWEEP_INTERVAL_MS,
    transportMode: options.transportMode ?? TRANSPORT,
  };
}

function getSessionIdHeader(req: Request): string | undefined {
  return req.get('mcp-session-id') || undefined;
}

function isOriginAllowed(origin: string | undefined, allowedOrigins: string[]): boolean {
  if (!origin) return true;
  if (allowedOrigins.includes('*')) return true;

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return false;
  }

  return allowedOrigins.some((candidate) => {
    if (!candidate) return false;
    if (candidate === origin) return true;

    if (!candidate.includes('://')) {
      return candidate === parsedOrigin.hostname;
    }

    try {
      const parsedCandidate = new URL(candidate);
      if (parsedCandidate.port) {
        return parsedCandidate.origin === parsedOrigin.origin;
      }
      return (
        parsedCandidate.protocol === parsedOrigin.protocol &&
        parsedCandidate.hostname === parsedOrigin.hostname
      );
    } catch {
      return false;
    }
  });
}

function buildAllowedHosts(host: string, port: number): string[] {
  const baseHosts = new Set<string>([
    host,
    `${host}:${port}`,
    '127.0.0.1',
    `127.0.0.1:${port}`,
    'localhost',
    `localhost:${port}`,
    '::1',
    `[::1]:${port}`,
  ]);

  if (host === '0.0.0.0' || host === '::') {
    baseHosts.add('0.0.0.0');
    baseHosts.add(`0.0.0.0:${port}`);
    baseHosts.add('::');
    baseHosts.add(`[::]:${port}`);
  }

  return Array.from(baseHosts);
}

function createOriginError(): Error & { status?: number } {
  const error = new Error('Origin not allowed by CORS') as Error & {
    status?: number;
  };
  error.status = 403;
  return error;
}

function asyncRoute(
  handler: (req: Request, res: Response) => Promise<void>,
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    void handler(req, res).catch(next);
  };
}

async function closeHttpServer(server: HttpServer): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

function buildEndpoints(
  host: string,
  port: number,
  transportMode: TransportMode,
): SkillMcpHttpServerInstance['endpoints'] {
  const baseUrl = `http://${host}:${port}`;
  return {
    health: `${baseUrl}/health`,
    ...(transportMode === 'stream' || transportMode === 'both'
      ? { mcp: `${baseUrl}/mcp` }
      : {}),
    ...(transportMode === 'sse' || transportMode === 'both'
      ? {
          messages: `${baseUrl}/messages`,
          sse: `${baseUrl}/sse`,
        }
      : {}),
  };
}

export async function startSkillMcpHttpServer(
  options: SkillMcpHttpServerOptions = {},
): Promise<SkillMcpHttpServerInstance> {
  const runtime = buildRuntimeOptions(options);
  const app = express();
  const streamSessions = new Map<string, StreamSessionRecord>();
  const sseSessions = new Map<string, SseSessionRecord>();
  const allowedHosts = buildAllowedHosts(runtime.host, runtime.port);

  let server: HttpServer | undefined;
  let closed = false;

  async function cleanupStreamSession(
    record: StreamSessionRecord,
    reason: string,
  ): Promise<void> {
    if (record.closing) return;
    record.closing = true;

    if (record.id) {
      streamSessions.delete(record.id);
    }

    log('info', 'Closing stream session', { reason, sessionId: record.id });
    await Promise.allSettled([record.transport.close(), record.server.close()]);
  }

  async function cleanupSseSession(
    record: SseSessionRecord,
    reason: string,
  ): Promise<void> {
    if (record.closing) return;
    record.closing = true;
    sseSessions.delete(record.id);

    log('info', 'Closing SSE session', { reason, sessionId: record.id });
    await Promise.allSettled([record.transport.close(), record.server.close()]);
  }

  function markSessionSeen(
    session:
      | StreamSessionRecord
      | SseSessionRecord
      | undefined,
  ): void {
    if (!session) return;
    session.lastSeenAt = Date.now();
  }

  const cleanupTimer = setInterval(() => {
    const now = Date.now();

    for (const session of streamSessions.values()) {
      if (now - session.lastSeenAt > runtime.sessionIdleTimeoutMs) {
        void cleanupStreamSession(session, 'idle_timeout');
      }
    }

    for (const session of sseSessions.values()) {
      if (now - session.lastSeenAt > runtime.sessionIdleTimeoutMs) {
        void cleanupSseSession(session, 'idle_timeout');
      }
    }
  }, runtime.sessionSweepIntervalMs);
  cleanupTimer.unref();

  app.disable('x-powered-by');
  app.use(express.json({ limit: runtime.bodyLimit }));
  app.use(
    cors({
      credentials: false,
      exposedHeaders: ['Mcp-Session-Id'],
      origin: (origin, callback) => {
        if (isOriginAllowed(origin || undefined, runtime.allowedOrigins)) {
          callback(null, origin || true);
          return;
        }
        callback(createOriginError());
      },
      allowedHeaders: [
        'Authorization',
        'Content-Type',
        'Last-Event-ID',
        'mcp-session-id',
        'Mcp-Session-Id',
      ],
      methods: ['DELETE', 'GET', 'OPTIONS', 'POST'],
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use((req, res, next) => {
    if (req.method === 'OPTIONS' || req.path === '/health' || !runtime.apiKey) {
      next();
      return;
    }

    const authorization = req.get('authorization');
    if (authorization === `Bearer ${runtime.apiKey}`) {
      next();
      return;
    }

    res.status(401).json({ error: 'Unauthorized' });
  });

  if (runtime.transportMode === 'stream' || runtime.transportMode === 'both') {
    app.post(
      '/mcp',
      asyncRoute(async (req, res) => {
        const sessionId = getSessionIdHeader(req);
        let session = sessionId ? streamSessions.get(sessionId) : undefined;

        if (sessionId && !session) {
          res.status(404).json({ error: 'Unknown MCP session' });
          return;
        }

        if (!session) {
          const mcpServer = createMcpServer();
          let record: StreamSessionRecord | undefined;

          const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (newSessionId: string) => {
              if (!record) return;
              record.id = newSessionId;
              streamSessions.set(newSessionId, record);
              log('info', 'Stream session initialized', {
                sessionId: newSessionId,
              });
            },
            enableDnsRebindingProtection: runtime.port !== 0,
            allowedHosts,
          });

          record = {
            createdAt: Date.now(),
            lastSeenAt: Date.now(),
            closing: false,
            transport,
            server: mcpServer,
          };

          transport.onclose = () => {
            void cleanupStreamSession(record!, 'transport_closed');
          };
          transport.onerror = (error) => {
            log('error', 'Stream transport error', { error: error.message });
          };

          await mcpServer.connect(transport);
          session = record;
        }

        markSessionSeen(session);
        await session.transport.handleRequest(req, res, req.body);
        markSessionSeen(session);
      }),
    );

    app.get(
      '/mcp',
      asyncRoute(async (req, res) => {
        const sessionId = getSessionIdHeader(req);
        if (!sessionId) {
          res.status(400).json({ error: 'Missing MCP session id' });
          return;
        }

        const session = streamSessions.get(sessionId);
        if (!session) {
          res.status(404).json({ error: 'Unknown MCP session' });
          return;
        }

        markSessionSeen(session);
        await session.transport.handleRequest(req, res);
        markSessionSeen(session);
      }),
    );

    app.delete(
      '/mcp',
      asyncRoute(async (req, res) => {
        const sessionId = getSessionIdHeader(req);
        if (!sessionId) {
          res.status(400).json({ error: 'Missing MCP session id' });
          return;
        }

        const session = streamSessions.get(sessionId);
        if (!session) {
          res.status(404).json({ error: 'Unknown MCP session' });
          return;
        }

        await cleanupStreamSession(session, 'client_terminated');
        res.status(200).json({ ok: true, sessionId });
      }),
    );
  }

  if (runtime.transportMode === 'sse' || runtime.transportMode === 'both') {
    app.get(
      '/sse',
      asyncRoute(async (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');

        const mcpServer = createMcpServer();
        const transport = new SSEServerTransport('/messages', res);
        const session: SseSessionRecord = {
          id: transport.sessionId,
          createdAt: Date.now(),
          lastSeenAt: Date.now(),
          closing: false,
          transport,
          server: mcpServer,
        };

        transport.onclose = () => {
          void cleanupSseSession(session, 'transport_closed');
        };
        transport.onerror = (error) => {
          log('error', 'SSE transport error', { error: error.message });
        };

        sseSessions.set(session.id, session);
        await mcpServer.connect(transport);
        markSessionSeen(session);
        log('info', 'SSE session started', { sessionId: session.id });
      }),
    );

    app.post(
      '/messages',
      asyncRoute(async (req, res) => {
        const sessionId =
          (req.query.sessionId || req.query.session_id) as string | undefined;
        if (!sessionId) {
          res.status(400).json({ error: 'Missing sessionId query parameter' });
          return;
        }

        const session = sseSessions.get(sessionId);
        if (!session) {
          res.status(404).json({ error: 'Unknown sessionId' });
          return;
        }

        markSessionSeen(session);
        await session.transport.handlePostMessage(req, res, req.body);
        markSessionSeen(session);
      }),
    );
  }

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      name: SERVER_NAME,
      version: SERVER_VERSION,
      auth: {
        required: Boolean(runtime.apiKey),
      },
      config: {
        allowedOrigins: runtime.allowedOrigins,
        bodyLimit: runtime.bodyLimit,
        host: runtime.host,
        port: runtime.port,
        transportMode: runtime.transportMode,
      },
      sessions: {
        sse: sseSessions.size,
        stream: streamSessions.size,
      },
      transports: {
        enabled: runtime.transportMode === 'both'
          ? ['stream', 'sse']
          : [runtime.transportMode],
      },
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.use((
    error: Error & { status?: number; type?: string },
    req: Request,
    res: Response,
    _next: NextFunction,
  ) => {
    const status =
      error.status ||
      (error.type === 'entity.parse.failed' ? 400 : undefined) ||
      500;
    const message =
      error.type === 'entity.parse.failed'
        ? 'Invalid JSON request body'
        : error.message || 'Internal server error';

    log(status >= 500 ? 'error' : 'warn', 'HTTP request failed', {
      error: message,
      method: req.method,
      path: req.path,
      status,
    });

    if (!res.headersSent) {
      res.status(status).json({ error: message });
    }
  });

  server = await new Promise<HttpServer>((resolve) => {
    const listeningServer = app.listen(runtime.port, runtime.host, () => {
      resolve(listeningServer);
    });
  });

  server.requestTimeout = runtime.requestTimeoutMs;
  server.headersTimeout = runtime.headersTimeoutMs;
  server.keepAliveTimeout = runtime.keepAliveTimeoutMs;

  const address = server.address();
  const actualPort =
    address && typeof address === 'object' ? address.port : runtime.port;
  const endpoints = buildEndpoints(runtime.host, actualPort, runtime.transportMode);

  log('info', 'Skill MCP Server listening', {
    authRequired: Boolean(runtime.apiKey),
    endpoints,
    transportMode: runtime.transportMode,
  });

  return {
    app,
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      cleanupTimer.close();

      await Promise.allSettled([
        ...Array.from(streamSessions.values(), (session) =>
          cleanupStreamSession(session, 'server_shutdown'),
        ),
        ...Array.from(sseSessions.values(), (session) =>
          cleanupSseSession(session, 'server_shutdown'),
        ),
      ]);

      if (server) {
        await closeHttpServer(server);
      }
    },
    endpoints,
    server,
  };
}
