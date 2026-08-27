import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { DmlTool } from '../types';

/**
 * File tools are sandboxed to DML_WORKSPACE_ROOT (default: process.cwd()).
 * Every path is resolved and verified to stay inside the root before any I/O.
 */
const WORKSPACE_ROOT = path.resolve(process.env.DML_WORKSPACE_ROOT || process.cwd());

export function resolveSafe(inputPath: string): string {
  const resolved = path.resolve(WORKSPACE_ROOT, inputPath);
  if (resolved !== WORKSPACE_ROOT && !resolved.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error(`Path escapes DML workspace root: ${inputPath}`);
  }
  return resolved;
}

function checksum(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 16);
}

function countLines(s: string): number {
  return s.length === 0 ? 0 : s.split('\n').length;
}

const MAX_FILE_BYTES = 1024 * 1024; // 1 MB read cap

export const fileReadTool: DmlTool = {
  name: 'file_read',
  description: 'Read a UTF-8 text file from the workspace',
  category: 'filesystem',
  requiresGate: false,
  isDestructive: false,
  timeoutMs: 10_000,
  argsSchema: {
    type: 'object',
    properties: { path: { type: 'string' } },
    required: ['path'],
  },
  async execute(args) {
    const target = resolveSafe(String(args.path));
    const stat = await fs.stat(target);
    if (stat.size > MAX_FILE_BYTES) {
      throw new Error(`File too large (${stat.size} bytes, cap ${MAX_FILE_BYTES})`);
    }
    const content = await fs.readFile(target, 'utf-8');
    return { path: args.path, content, bytes: stat.size };
  },
};

export const fileWriteTool: DmlTool = {
  name: 'file_write',
  description: 'Write (create or overwrite) a UTF-8 text file in the workspace',
  category: 'filesystem',
  requiresGate: true,
  isDestructive: true,
  timeoutMs: 10_000,
  argsSchema: {
    type: 'object',
    properties: { path: { type: 'string' }, content: { type: 'string' } },
    required: ['path', 'content'],
  },
  async execute(args) {
    const target = resolveSafe(String(args.path));
    const content = String(args.content);
    let existed = true;
    let before = '';
    try {
      before = await fs.readFile(target, 'utf-8');
    } catch {
      existed = false;
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf-8');
    return {
      path: args.path,
      type: existed ? 'modified' : 'created',
      linesAdded: countLines(content),
      linesRemoved: existed ? countLines(before) : 0,
      checksumBefore: existed ? checksum(before) : undefined,
      checksumAfter: checksum(content),
    };
  },
};

export const fileEditTool: DmlTool = {
  name: 'file_edit',
  description: 'Replace an exact string occurrence in a workspace file',
  category: 'filesystem',
  requiresGate: true,
  isDestructive: true,
  timeoutMs: 10_000,
  argsSchema: {
    type: 'object',
    properties: {
      path: { type: 'string' },
      oldString: { type: 'string' },
      newString: { type: 'string' },
    },
    required: ['path', 'oldString', 'newString'],
  },
  async execute(args) {
    const target = resolveSafe(String(args.path));
    const before = await fs.readFile(target, 'utf-8');
    const oldString = String(args.oldString);
    const newString = String(args.newString);
    const occurrences = before.split(oldString).length - 1;
    if (occurrences === 0) {
      throw new Error('oldString not found in file');
    }
    if (occurrences > 1) {
      throw new Error(`oldString is ambiguous (${occurrences} occurrences)`);
    }
    const after = before.replace(oldString, newString);
    await fs.writeFile(target, after, 'utf-8');
    return {
      path: args.path,
      type: 'modified',
      linesAdded: Math.max(0, countLines(after) - countLines(before)),
      linesRemoved: Math.max(0, countLines(before) - countLines(after)),
      checksumBefore: checksum(before),
      checksumAfter: checksum(after),
    };
  },
};

async function walk(dir: string, depth: number, maxDepth: number, out: string[]): Promise<void> {
  if (depth > maxDepth) return;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name.startsWith('.env')) continue;
    const full = path.join(dir, entry.name);
    out.push(full);
    if (entry.isDirectory()) {
      await walk(full, depth + 1, maxDepth, out);
    }
  }
}

export const fileSearchTool: DmlTool = {
  name: 'file_search',
  description: 'Find workspace files whose relative path contains a substring',
  category: 'filesystem',
  requiresGate: false,
  isDestructive: false,
  timeoutMs: 20_000,
  argsSchema: {
    type: 'object',
    properties: {
      query: { type: 'string' },
      maxDepth: { type: 'number' },
      maxResults: { type: 'number' },
    },
    required: ['query'],
  },
  async execute(args) {
    const query = String(args.query).toLowerCase();
    const maxDepth = typeof args.maxDepth === 'number' ? Math.min(args.maxDepth, 8) : 4;
    const maxResults = typeof args.maxResults === 'number' ? Math.min(args.maxResults, 200) : 50;
    const all: string[] = [];
    await walk(WORKSPACE_ROOT, 0, maxDepth, all);
    const matches = all
      .map((p) => path.relative(WORKSPACE_ROOT, p))
      .filter((rel) => rel.toLowerCase().includes(query))
      .slice(0, maxResults);
    return { query: args.query, matches, scanned: all.length };
  },
};

export const dirListTool: DmlTool = {
  name: 'dir_list',
  description: 'List entries of a workspace directory',
  category: 'filesystem',
  requiresGate: false,
  isDestructive: false,
  timeoutMs: 10_000,
  argsSchema: {
    type: 'object',
    properties: { path: { type: 'string' } },
    required: [],
  },
  async execute(args) {
    const target = resolveSafe(String(args.path ?? '.'));
    const entries = await fs.readdir(target, { withFileTypes: true });
    return {
      path: args.path ?? '.',
      entries: entries.map((e) => ({ name: e.name, type: e.isDirectory() ? 'dir' : 'file' })),
    };
  },
};
