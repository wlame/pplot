/**
 * A small JSON Schema validator for the tests: it knows the keywords that Panora's schemas
 * use (`SCHEMA_KEYWORDS` in `src/schema.ts`), with their standard meaning, and nothing more.
 * It saves a dependency; editors and other tools use full validators on the same files.
 */
type Schema = Record<string, unknown>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** True when a value has a JSON Schema type. */
function hasType(value: unknown, type: string): boolean {
  switch (type) {
    case "object":
      return isObject(value);
    case "array":
      return Array.isArray(value);
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return Number.isInteger(value);
    default:
      throw new Error(`Unknown type in a schema: ${type}`);
  }
}

/**
 * Checks a value against a schema. Returns one message per problem, each with the path of
 * the value ("/nodes/0/kind"); an empty list means the value is valid.
 */
export function validate(root: Schema, value: unknown): string[] {
  const all: string[] = [];
  const check = (schema: Schema, at: unknown, path: string, problems = all): void => {
    const fail = (message: string) => problems.push(`${path || "/"}: ${message}`);
    // The checks of the parts of this value report into the same list.
    const inner = (part: Schema, item: unknown, where: string) =>
      check(part, item, where, problems);
    if (typeof schema.$ref === "string") {
      const name = schema.$ref.replace("#/$defs/", "");
      const target = (root.$defs as Record<string, Schema> | undefined)?.[name];
      if (!target) throw new Error(`Unknown $ref: ${schema.$ref}`);
      inner(target, at, path);
    }
    if (schema.type !== undefined) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type];
      if (!types.some((type) => hasType(at, type as string))) {
        fail(`must be ${types.join(" or ")}`);
        return;
      }
    }
    if ("const" in schema && at !== schema.const) fail(`must be ${JSON.stringify(schema.const)}`);
    if (Array.isArray(schema.enum) && !schema.enum.includes(at)) {
      fail(`must be one of ${schema.enum.join(", ")}`);
    }
    if (Array.isArray(schema.anyOf)) {
      // A value is valid when one choice has no problems.
      const fits = schema.anyOf.some((option) => {
        const trial: string[] = [];
        check(option as Schema, at, path, trial);
        return trial.length === 0;
      });
      if (!fits) fail("matches none of the allowed forms");
    }
    if (typeof at === "number") {
      if (typeof schema.minimum === "number" && at < schema.minimum)
        fail(`must be at least ${schema.minimum}`);
      if (typeof schema.maximum === "number" && at > schema.maximum)
        fail(`must be at most ${schema.maximum}`);
      if (typeof schema.exclusiveMinimum === "number" && at <= schema.exclusiveMinimum) {
        fail(`must be above ${schema.exclusiveMinimum}`);
      }
    }
    if (typeof at === "string") {
      if (typeof schema.minLength === "number" && [...at].length < schema.minLength)
        fail("is too short");
      if (typeof schema.pattern === "string" && !new RegExp(schema.pattern, "u").test(at)) {
        fail(`must match ${schema.pattern}`);
      }
    }
    if (Array.isArray(at)) {
      if (typeof schema.minItems === "number" && at.length < schema.minItems)
        fail("has too few items");
      if (typeof schema.maxItems === "number" && at.length > schema.maxItems)
        fail("has too many items");
      if (isObject(schema.items)) {
        at.forEach((item, position) => {
          inner(schema.items as Schema, item, `${path}/${position}`);
        });
      }
    }
    if (isObject(at)) {
      const properties = (schema.properties ?? {}) as Record<string, Schema>;
      for (const name of (schema.required ?? []) as string[]) {
        if (!Object.hasOwn(at, name)) fail(`needs "${name}"`);
      }
      for (const [name, item] of Object.entries(at)) {
        if (Object.hasOwn(properties, name)) inner(properties[name]!, item, `${path}/${name}`);
        else if (schema.additionalProperties === false) fail(`has an unknown field "${name}"`);
        else if (isObject(schema.additionalProperties)) {
          inner(schema.additionalProperties, item, `${path}/${name}`);
        }
      }
    }
  };
  check(root, value, "");
  return all;
}

/** Every keyword used anywhere in a schema, to compare with the list the validator knows. */
export function keywordsOf(schema: Schema): Set<string> {
  const found = new Set<string>();
  const walk = (part: unknown): void => {
    if (!isObject(part)) return;
    for (const [key, value] of Object.entries(part)) {
      found.add(key);
      if (key === "properties" || key === "$defs") {
        for (const inner of Object.values(value as Schema)) walk(inner);
      } else if (key === "anyOf") {
        for (const inner of value as unknown[]) walk(inner);
      } else if (key === "items" || key === "additionalProperties") {
        walk(value);
      }
    }
  };
  walk(schema);
  return found;
}
