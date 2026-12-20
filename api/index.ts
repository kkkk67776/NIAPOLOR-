import type { Request, Response } from 'express';

type ServerModule = {
  app: (req: Request, res: Response) => unknown;
  ensureServerInitialized: () => Promise<void>;
  getReadOnlyHealthDiagnostics: () => Promise<Record<string, unknown>>;
  getReadOnlySecuritySystemStatus: () => Promise<Record<string, unknown>>;
};

let serverModulePromise: Promise<ServerModule> | null = null;

function loadServerModule(): Promise<ServerModule> {
  if (serverModulePromise) return serverModulePromise;
  const modulePromise = import('./_server.mjs').catch((err) => {
    console.error('[Vercel API] Failed to load ./_server.mjs:', err);
    serverModulePromise = null;
    throw err;
  });
  serverModulePromise = modulePromise;
  return modulePromise;
}

export default async function handler(req: Request, res: Response) {
  try {
    const server = await loadServerModule();
    const requestPath = (req.url || '/').split('?')[0];
    if (requestPath === '/api/health' || requestPath === '/api/security/systemStatus') {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      const body =
        requestPath === '/api/health'
          ? await server.getReadOnlyHealthDiagnostics()
          : await server.getReadOnlySecuritySystemStatus();
      res.statusCode = 200;
      return res.end(JSON.stringify(body));
    }
    await server.ensureServerInitialized();
    return server.app(req, res);
  } catch (err) {
    console.error('[Vercel API] Handler error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          success: false,
          error: 'تعذر تشغيل الخادم حالياً. يرجى المحاولة لاحقاً.',
          code: 'SERVER_INIT_ERROR',
        })
      );
    }
  }
}
