/**
 * What of `products.specs` a customer reads on the product page. The column holds two things: what
 * people wrote about the product (`მასალა`, `სისქე`, `Fire class`) and what the engine keeps there
 * (`triangles`, `source`, `normalUrl`, `textureScaleM`), whose keys are code identifiers — those
 * say nothing to a customer and are left out.
 */
const ENGINE_KEY = /^[a-z][A-Za-z0-9]*$/;

export function shownSpecs(specs: unknown): Array<[string, string]> {
  if (!specs || typeof specs !== 'object' || Array.isArray(specs)) return [];
  return Object.entries(specs)
    .filter(([key, value]) => !ENGINE_KEY.test(key) && (typeof value === 'string' || typeof value === 'number'))
    .map(([key, value]) => [key, String(value)]);
}
