import { z } from 'zod';

export interface HttpJsonOptions<T> {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  expectedStatus?: number | number[];
  schema?: z.ZodType<T>;
}

export interface HttpResponse<T> {
  status: number;
  headers: Headers;
  data: T;
  rawText: string;
}

export interface HttpTextOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  expectedStatus?: number | number[];
}

export interface HttpTextResponse {
  status: number;
  headers: Headers;
  text: string;
}

function assertStatus(
  method: string,
  url: string,
  status: number,
  rawText: string,
  expectedStatus: number | number[] = 200
): void {
  const allowed = Array.isArray(expectedStatus) ? expectedStatus : [expectedStatus];
  if (!allowed.includes(status)) {
    const preview = rawText.slice(0, 300);
    throw new Error(
      `HTTP ${method} ${url} returned status ${status}, expected ${allowed.join(' | ')}. Body preview: ${preview}`
    );
  }
}

export async function fetchText(
  url: string,
  options: HttpTextOptions = {}
): Promise<HttpTextResponse> {
  const method = options.method ?? 'GET';
  const response = await fetch(url, {
    method,
    headers: options.headers,
    body: options.body,
  });
  const text = await response.text();
  assertStatus(method, url, response.status, text, options.expectedStatus);
  return {
    status: response.status,
    headers: response.headers,
    text,
  };
}

export async function fetchJson<T>(
  url: string,
  options: HttpJsonOptions<T> & { schema: z.ZodType<T> }
): Promise<HttpResponse<T>>;
export async function fetchJson<T = unknown>(
  url: string,
  options?: HttpJsonOptions<T>
): Promise<HttpResponse<T>>;
export async function fetchJson<T>(
  url: string,
  options: HttpJsonOptions<T> = {}
): Promise<HttpResponse<T>> {
  const method = options.method ?? 'GET';
  const response = await fetch(url, {
    method,
    headers: {
      accept: 'application/json',
      ...(options.headers ?? {}),
    },
    body: options.body,
  });

  const rawText = await response.text();
  assertStatus(method, url, response.status, rawText, options.expectedStatus);

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `HTTP ${method} ${url} returned invalid JSON (${message}). Body preview: ${rawText.slice(0, 300)}`
    );
  }

  if (options.schema) {
    const result = options.schema.safeParse(parsed);
    if (!result.success) {
      const issues = result.error.issues
        .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
        .join('; ');
      throw new Error(`Schema validation failed for ${method} ${url}: ${issues}`);
    }
    return {
      status: response.status,
      headers: response.headers,
      data: result.data,
      rawText,
    };
  }

  return {
    status: response.status,
    headers: response.headers,
    data: parsed as T,
    rawText,
  };
}
