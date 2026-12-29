import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv";
import addFormats from "ajv-formats";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const spec = JSON.parse(readFileSync(join(ROOT, "openapi/openapi.json"), "utf8"));

function convert(schema) {
  if (!schema || typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map(convert);
  const out = { ...schema };
  if (out.nullable) {
    const { nullable, ...rest } = out;
    return { anyOf: [convert(rest), { type: "null" }] };
  }
  if (out.properties) {
    out.properties = Object.fromEntries(
      Object.entries(out.properties).map(([key, value]) => [key, convert(value)]),
    );
  }
  if (out.items) out.items = convert(out.items);
  if (out.additionalProperties && typeof out.additionalProperties === "object") {
    out.additionalProperties = convert(out.additionalProperties);
  }
  if (out.allOf) out.allOf = out.allOf.map(convert);
  if (out.anyOf) out.anyOf = out.anyOf.map(convert);
  if (out.oneOf) out.oneOf = out.oneOf.map(convert);
  if (typeof out.exclusiveMinimum === "boolean") delete out.exclusiveMinimum;
  if (typeof out.exclusiveMaximum === "boolean") delete out.exclusiveMaximum;
  return out;
}

const ajv = new Ajv({ strict: false, allErrors: true, validateSchema: false });
addFormats(ajv);
ajv.addSchema({ $id: "printhq", components: convert(spec.components) });

function resolve(schema, seen = new Set()) {
  if (!schema || typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map((item) => resolve(item, seen));
  if (schema.$ref) {
    if (seen.has(schema.$ref)) return {};
    seen.add(schema.$ref);
    const path = schema.$ref.replace(/^#\//, "").split("/");
    let cur = spec;
    for (const part of path) cur = cur[part];
    return resolve(cur, seen);
  }
  const out = { ...schema };
  if (out.properties) {
    out.properties = Object.fromEntries(
      Object.entries(out.properties).map(([key, value]) => [key, resolve(value, seen)]),
    );
  }
  if (out.items) out.items = resolve(out.items, seen);
  if (out.additionalProperties && typeof out.additionalProperties === "object") {
    out.additionalProperties = resolve(out.additionalProperties, seen);
  }
  if (out.allOf) out.allOf = out.allOf.map((item) => resolve(item, seen));
  if (out.anyOf) out.anyOf = out.anyOf.map((item) => resolve(item, seen));
  if (out.oneOf) out.oneOf = out.oneOf.map((item) => resolve(item, seen));
  return out;
}

function compile(schema) {
  return ajv.compile(convert(resolve(schema)));
}

const operations = [];
for (const [path, methods] of Object.entries(spec.paths)) {
  const pattern = new RegExp(
    `^${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{([^}]+)\\\}/g, "([^/]+)")}$`,
  );
  for (const [method, op] of Object.entries(methods)) {
    if (!op || typeof op !== "object" || method.startsWith("x-")) continue;
    operations.push({ path, method: method.toUpperCase(), op, pattern });
  }
}

function matchOperation(method, pathname) {
  return operations.find((row) => row.method === method && row.pattern.test(pathname));
}

function headerValue(headers, name) {
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
}

export function validateRequest(request) {
  const errors = [];
  const matched = matchOperation(request.method, request.path);
  if (!matched) {
    return [`No OpenAPI operation for ${request.method} ${request.path}`];
  }
  const { op } = matched;
  const security = op.security;
  if (Array.isArray(security) && security.some((item) => item.bearer)) {
    const auth = headerValue(request.headers, "authorization") || "";
    if (!/^Bearer\s+\S+/.test(auth)) {
      errors.push(`${request.method} ${request.path} is missing a Bearer token`);
    }
  }

  for (const param of op.parameters || []) {
    if (param.in === "query" && request.query?.[param.name] !== undefined) {
      const validate = compile(param.schema || { type: "string" });
      const raw = request.query[param.name];
      const value = param.schema?.type === "number" || param.schema?.type === "integer" ? Number(raw) : raw;
      if (!validate(value)) {
        errors.push(`Query ${param.name}: ${ajv.errorsText(validate.errors)}`);
      }
    }
    if (param.in === "header" && param.required) {
      if (!headerValue(request.headers, param.name)) {
        errors.push(`Missing required header ${param.name}`);
      }
    }
    if (param.in === "header" && headerValue(request.headers, param.name) && param.schema) {
      const validate = compile(param.schema);
      if (!validate(headerValue(request.headers, param.name))) {
        errors.push(`Header ${param.name}: ${ajv.errorsText(validate.errors)}`);
      }
    }
  }

  const content = op.requestBody?.content || {};
  const jsonBody = content["application/json"];
  if (op.requestBody?.required && jsonBody && (request.body === null || request.body === undefined || request.body === "")) {
    errors.push(`${request.method} ${request.path} requires a JSON body`);
  }
  if (jsonBody?.schema && request.body && typeof request.body === "object") {
    const validate = compile(jsonBody.schema);
    if (!validate(request.body)) {
      errors.push(`${request.method} ${request.path} body: ${ajv.errorsText(validate.errors)}`);
    }
  }
  return errors;
}

export function validateAll(requests) {
  const failures = [];
  for (const request of requests) {
    const errors = validateRequest(request);
    if (errors.length) failures.push({ request: `${request.method} ${request.path}`, errors });
  }
  return failures;
}
