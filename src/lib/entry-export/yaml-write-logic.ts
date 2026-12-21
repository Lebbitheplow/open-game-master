// YAML as a statblock note holds it: block maps and lists, every string in
// double quotes (YAML reads a JSON string as its own), so no name with a
// colon or a leading dash is ever read back as something else. Only what the
// exporters write: objects, arrays, strings, numbers, booleans. Pure.

type Value = string | number | boolean | null | undefined | Value[] | { [key: string]: Value };

const PLAIN_KEY = /^[A-Za-z_][A-Za-z0-9_ ]*$/;

function scalar(value: string | number | boolean | null | undefined): string {
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "0";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value === null || value === undefined) return "null";
  return JSON.stringify(value);
}

const keyOf = (key: string) => (PLAIN_KEY.test(key) && key.trim() === key ? key : JSON.stringify(key));

function isBlock(value: Value): boolean {
  return (Array.isArray(value) && value.length > 0) || (typeof value === "object" && value !== null && !Array.isArray(value) && Object.keys(value).length > 0);
}

function lines(value: Value, indent: string): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      if (!isBlock(item)) return [`${indent}- ${Array.isArray(item) ? "[]" : typeof item === "object" && item !== null ? "{}" : scalar(item as string)}`];
      const inner = lines(item, `${indent}  `);
      return [`${indent}- ${inner[0].trimStart()}`, ...inner.slice(1)];
    });
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, item]) => {
      if (item === undefined) return [];
      if (!isBlock(item)) return [`${indent}${keyOf(key)}: ${Array.isArray(item) ? "[]" : typeof item === "object" && item !== null ? "{}" : scalar(item)}`];
      return [`${indent}${keyOf(key)}:`, ...lines(item, Array.isArray(item) ? indent : `${indent}  `)];
    });
  }
  return [`${indent}${scalar(value)}`];
}

export function toYaml(value: Value, comments: string[] = []): string {
  return [...comments.map((comment) => `# ${comment.replace(/\s*\n\s*/g, " ")}`), ...lines(value, "")].join("\n") + "\n";
}
