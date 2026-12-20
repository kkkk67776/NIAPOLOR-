import type { Request, Response } from 'express';

export declare const app: (req: Request, res: Response) => unknown;
export declare function ensureServerInitialized(): Promise<void>;
export declare function getReadOnlyHealthDiagnostics(): Promise<Record<string, unknown>>;
export declare function getReadOnlySecuritySystemStatus(): Promise<Record<string, unknown>>;
