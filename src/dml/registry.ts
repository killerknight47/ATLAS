import { DmlTool, DmlToolRegistry, ToolCategory, ToolName } from './types';

/**
 * Minimal JSON-schema-lite validator: checks required fields and primitive
 * types declared in each tool's argsSchema ({ type: 'object', properties, required }).
 */
function validateAgainstSchema(schema: Record<string, any>, args: unknown): string[] {
  const errors: string[] = [];
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    return ['args must be an object'];
  }
  const record = args as Record<string, unknown>;
  const required: string[] = Array.isArray(schema.required) ? schema.required : [];
  for (const key of required) {
    if (record[key] === undefined || record[key] === null) {
      errors.push(`missing required arg: ${key}`);
    }
  }
  const properties: Record<string, any> = schema.properties || {};
  for (const [key, value] of Object.entries(record)) {
    const propSchema = properties[key];
    if (!propSchema) continue; // additional properties tolerated
    const expected = propSchema.type;
    if (!expected || value === undefined) continue;
    const actual = Array.isArray(value) ? 'array' : typeof value;
    if (expected !== actual) {
      errors.push(`arg "${key}" must be ${expected}, got ${actual}`);
    }
  }
  return errors;
}

export class ToolRegistry implements DmlToolRegistry {
  private tools = new Map<ToolName, DmlTool>();

  register(tool: DmlTool): void {
    this.tools.set(tool.name, tool);
  }

  get(name: ToolName): DmlTool {
    const tool = this.tools.get(name);
    if (!tool) {
      throw new Error(`Unknown tool: ${name}`);
    }
    return tool;
  }

  has(name: string): name is ToolName {
    return this.tools.has(name as ToolName);
  }

  list(): DmlTool[] {
    return Array.from(this.tools.values());
  }

  listByCategory(category: ToolCategory): DmlTool[] {
    return this.list().filter((t) => t.category === category);
  }

  validateArgs(name: ToolName, args: unknown): { valid: boolean; errors?: string[] } {
    const tool = this.tools.get(name);
    if (!tool) return { valid: false, errors: [`Unknown tool: ${name}`] };
    const errors = validateAgainstSchema(tool.argsSchema, args);
    return errors.length === 0 ? { valid: true } : { valid: false, errors };
  }
}
