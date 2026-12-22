/**
 * Compact form of a save: a game holds tens of thousands of similar objects,
 * so the names of their fields are written once ("shapes") and each object
 * becomes a list: the index of its shape followed by its values. Lists start
 * with -1 to tell them apart. Nothing is lost: like JSON, only undefined
 * fields are dropped.
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export interface PackedSave {
  packed: 1;
  shapes: string[][];
  data: Json;
}

export function pack(value: unknown): PackedSave {
  const shapes: string[][] = [];
  const known = new Map<string, number>();
  const walk = (v: unknown): Json => {
    if (typeof v !== 'object' || v === null) return (v ?? null) as Json;
    if (Array.isArray(v)) {
      const out: Json[] = [-1];
      for (const x of v) out.push(walk(x));
      return out;
    }
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).filter((k) => o[k] !== undefined);
    const id = keys.join('\n');
    let shape = known.get(id);
    if (shape === undefined) {
      shape = shapes.push(keys) - 1;
      known.set(id, shape);
    }
    const out: Json[] = [shape];
    for (const k of keys) out.push(walk(o[k]));
    return out;
  };
  const data = walk(value);
  return { packed: 1, shapes, data };
}

export function unpack(save: PackedSave): unknown {
  const walk = (v: Json): unknown => {
    if (!Array.isArray(v)) return v;
    if (v[0] === -1) return v.slice(1).map(walk);
    const keys = save.shapes[v[0] as number];
    const out: Record<string, unknown> = {};
    for (let i = 0; i < keys.length; i++) out[keys[i]] = walk(v[i + 1]);
    return out;
  };
  return walk(save.data);
}

export function isPacked(v: unknown): v is PackedSave {
  return !!v && typeof v === 'object' && (v as PackedSave).packed === 1 && Array.isArray((v as PackedSave).shapes);
}
