import { Request, Response, NextFunction } from 'express';

export const MAX_QUERY_LENGTH = 10_000;
export const MAX_CONTEXT_LENGTH = 20_000;
export const MAX_ATTACHMENTS = 10;

const API_KEY_FIELDS = [
  'geminiKey',
  'groqKey',
  'openRouterKey',
  'openAIKey',
  'cloudflareKey',
  'cloudflareAccountId',
];

export const MAX_CUSTOM_PROVIDERS = 20;

/** Validate one extendable OpenAI-compatible provider entry. */
function isCustomOpenAIProvider(value: any): boolean {
  if (!isPlainObject(value)) return false;
  if (typeof value.name !== 'string' || !value.name.trim()) return false;
  if (typeof value.baseUrl !== 'string' || value.baseUrl.trim().length < 8) return false;
  if (typeof value.defaultModel !== 'string' || !value.defaultModel.trim()) return false;
  if (value.apiKey !== undefined && (typeof value.apiKey !== 'string' || value.apiKey.length > 512)) return false;
  return true;
}

/** Validate the extendable-providers array, or throw a descriptive error. */
function validateCustomProviders(apiKeys: any): string | null {
  const custom = apiKeys?.customOpenAIProviders;
  if (custom === undefined) return null;
  if (!Array.isArray(custom)) return 'apiKeys.customOpenAIProviders must be an array.';
  if (custom.length > MAX_CUSTOM_PROVIDERS) {
    return `apiKeys.customOpenAIProviders exceeds the ${MAX_CUSTOM_PROVIDERS} provider limit.`;
  }
  for (const entry of custom) {
    if (!isCustomOpenAIProvider(entry)) {
      return 'apiKeys.customOpenAIProviders entries must be objects with name, baseUrl, defaultModel (and optional apiKey < 512 chars).';
    }
  }
  return null;
}

function isPlainObject(value: any): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function requireBody(req: Request, res: Response, next: NextFunction): void {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Request body must be a JSON object.' });
    return;
  }
  next();
}

export function validateExecutionPayload(req: Request, res: Response, next: NextFunction): void {
  const { query, context, attachments, apiKeys } = req.body;

  if (typeof query !== 'string' || query.trim().length === 0) {
    res.status(400).json({ error: 'A non-empty string "query" field is required.' });
    return;
  }
  if (query.length > MAX_QUERY_LENGTH) {
    res.status(400).json({ error: `Query exceeds the ${MAX_QUERY_LENGTH} character limit.` });
    return;
  }
  if (context !== undefined && (typeof context !== 'string' || context.length > MAX_CONTEXT_LENGTH)) {
    res.status(400).json({ error: `Context must be a string under ${MAX_CONTEXT_LENGTH} characters.` });
    return;
  }
  if (attachments !== undefined && (!Array.isArray(attachments) || attachments.length > MAX_ATTACHMENTS)) {
    res.status(400).json({ error: `Attachments must be an array of at most ${MAX_ATTACHMENTS} items.` });
    return;
  }
  if (apiKeys !== undefined) {
    if (!isPlainObject(apiKeys)) {
      res.status(400).json({ error: 'apiKeys must be an object.' });
      return;
    }
    for (const field of API_KEY_FIELDS) {
      const value = apiKeys[field];
      if (value !== undefined && (typeof value !== 'string' || value.length > 512)) {
        res.status(400).json({ error: `apiKeys.${field} must be a string under 512 characters.` });
        return;
      }
    }
    const customErr = validateCustomProviders(apiKeys);
    if (customErr) {
      res.status(400).json({ error: customErr });
      return;
    }
  }
  next();
}

export function validateKeysPayload(req: Request, res: Response, next: NextFunction): void {
  for (const field of API_KEY_FIELDS) {
    const value = req.body[field];
    if (value !== undefined && (typeof value !== 'string' || value.length > 512)) {
      res.status(400).json({ error: `${field} must be a string under 512 characters.` });
      return;
    }
  }
  next();
}

export function validateModelSwitchPayload(req: Request, res: Response, next: NextFunction): void {
  for (const field of ['primaryGemini', 'fallbackGemini', 'groqModel', 'openRouterModel']) {
    const value = req.body[field];
    if (value !== undefined && (typeof value !== 'string' || !/^[a-zA-Z0-9._\/-]{1,128}$/.test(value))) {
      res.status(400).json({ error: `${field} must be a valid model identifier.` });
      return;
    }
  }
  next();
}
