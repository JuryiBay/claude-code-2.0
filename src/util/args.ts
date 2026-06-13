/**
 * Defensive readers for tool arguments. A local model can emit loosely-typed
 * JSON, so every tool validates its inputs through these helpers rather than
 * trusting the shape blindly.
 */

type Bag = Record<string, unknown>;

export function getString(o: Bag, key: string, opts: { required?: boolean } = {}): string | undefined {
  const v = o[key];
  if (v === undefined || v === null) {
    if (opts.required) throw new Error(`Missing required argument "${key}".`);
    return undefined;
  }
  if (typeof v === 'string') return v;
  throw new Error(`Argument "${key}" must be a string.`);
}

export function getNumber(o: Bag, key: string, opts: { required?: boolean } = {}): number | undefined {
  const v = o[key];
  if (v === undefined || v === null) {
    if (opts.required) throw new Error(`Missing required argument "${key}".`);
    return undefined;
  }
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  throw new Error(`Argument "${key}" must be a number.`);
}

export function getBoolean(o: Bag, key: string): boolean | undefined {
  const v = o[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  throw new Error(`Argument "${key}" must be a boolean.`);
}
