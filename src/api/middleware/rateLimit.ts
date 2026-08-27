import rateLimit from 'express-rate-limit';
import { Request } from 'express';

// Key by verified uid when authenticated, falling back to IP.
const keyGenerator = (req: Request): string => req.user?.uid || req.ip || 'unknown';

const rateLimitResponse = {
  error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded. Please slow down.' },
};

// IP-based global safety net across all API traffic.
export const ipSafetyLimiter = rateLimit({
  windowMs: 60_000,
  max: 300,
  keyGenerator: (req: Request) => req.ip || 'unknown',
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitResponse,
});

// Expensive full-pipeline executions (swarm-debate is heaviest).
export const swarmLimiter = rateLimit({
  windowMs: 60_000,
  max: 5,
  keyGenerator,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitResponse,
});

export const aiExecutionLimiter = rateLimit({
  windowMs: 60_000,
  max: 20,
  keyGenerator,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitResponse,
});

// Planning-only endpoint, still triggers provider calls.
export const planningLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  keyGenerator,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitResponse,
});

export const apiLimiter = rateLimit({
  windowMs: 60_000,
  max: 120,
  keyGenerator,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitResponse,
});
