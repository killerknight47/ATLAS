import { Request, Response, NextFunction } from 'express';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth, DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../../../firebase-applet-config.json';

export interface AuthenticatedUser {
  uid: string;
  email?: string;
  emailVerified?: boolean;
  provider?: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthenticatedUser;
  }
}

// Token verification is cryptographic (Google public certs + project audience);
// only the project ID is required — no service-account credentials.
if (!getApps().length) {
  initializeApp({ projectId: firebaseConfig.projectId });
}

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Provide a Firebase ID token in the Authorization header.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Empty bearer token.' });
    return;
  }

  try {
    const decoded: DecodedIdToken = await getAuth().verifyIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: decoded.email_verified,
      provider: decoded.firebase?.sign_in_provider,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}
