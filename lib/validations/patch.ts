import { z } from 'zod';

/** A field as an edit takes it: left out is left out, never the default a new row starts with. */
type PatchField<F> = z.ZodOptional<F extends z.ZodDefault<infer Inner> ? Inner : F extends z.core.SomeType ? F : never>;

/**
 * The schema of an edit (`PATCH`): every field optional, and one that was not sent stays unsent.
 * Not `schema.partial()`: Zod 4 fills a missing field's `.default()` in there, so renaming a
 * hidden product would show it again.
 */
export function patchOf<S extends z.ZodRawShape>(schema: z.ZodObject<S>): z.ZodObject<{ [K in keyof S]: PatchField<S[K]> }> {
  const fields = Object.entries(schema.shape).map(([key, field]) => {
    const inner = field instanceof z.ZodDefault ? field.unwrap() : field;
    return [key, z.optional(inner as z.ZodType)] as const;
  });
  return z.object(Object.fromEntries(fields)) as unknown as z.ZodObject<{ [K in keyof S]: PatchField<S[K]> }>;
}
