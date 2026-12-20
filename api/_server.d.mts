import type { Request, Response } from 'express';

export declare const app: (req: Request, res: Response) => unknown;
export declare function ensureServerInitialized(): Promise<void>;
