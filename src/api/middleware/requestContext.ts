import { Request, Response, NextFunction } from 'express';

export interface AtlasRequestContext {
  uid: string;
  email?: string;
  emailVerified?: boolean;
  requestId: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    atlasContext?: AtlasRequestContext;
  }
}

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  req.atlasContext = {
    uid: req.user.uid,
    email: req.user.email,
    emailVerified: req.user.emailVerified,
    requestId: `REQ-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
  };
  next();
}

/**
 * Rejects requests whose client-supplied uid/userId contradicts the
 * verified token identity. Ownership always derives from the token.
 */
export function rejectForeignUid(body: any, uid: string): string | null {
  const claimed = body?.uid || body?.userId;
  if (claimed && typeof claimed === 'string' && claimed !== uid) {
    return 'Client-supplied user identity does not match the authenticated token.';
  }
  return null;
}
