import type { Request, Response } from 'express';

type ServerModule = {
  app: (req: Request, res: Response) => unknown;
  ensureServerInitialized: () => Promise<void>;
};

let serverModulePromise: Promise<ServerModule> | null = null;

function loadServerModule(): Promise<ServerModule> {
  if (!serverModulePromise) {
    serverModulePromise = import('./_server.mjs').catch((err) => {
      console.error('[Vercel API] Failed to load ./_server.mjs:', err);
      serverModulePromise = null;
      throw err;
    });
  }
  return serverModulePromise;
}

export default async function handler(req: Request, res: Response) {
  try {
    const { app, ensureServerInitialized } = await loadServerModule();
    await ensureServerInitialized();
    return app(req, res);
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
