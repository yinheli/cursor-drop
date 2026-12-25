export interface ApiResult {
  status: number;
  ok: boolean;
  json: Record<string, unknown> | null;
  networkError?: boolean;
}

export interface ApiOptions {
  method?: string;
  body?: string;
  auth?: boolean;
  timeout?: number;
}

const REQUEST_TIMEOUT_MS = 15000;

export function createApi(getToken: () => string): (
  path: string,
  opts?: ApiOptions,
) => Promise<ApiResult> {
  return function api(path, opts = {}) {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body != null) headers['Content-Type'] = 'application/json';
    const token = opts.auth ? getToken() : '';
    if (token) headers['Authorization'] = 'Bearer ' + token;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer = 0;
    if (controller) {
      timer = window.setTimeout(() => controller.abort(), opts.timeout || REQUEST_TIMEOUT_MS);
    }
    const init: RequestInit = {
      method: opts.method || 'GET',
      headers,
      cache: 'no-store',
      credentials: 'same-origin',
    };
    if (opts.body != null) init.body = opts.body;
    if (controller) init.signal = controller.signal;
    return window
      .fetch(path, init)
      .then((res) => {
        if (timer) window.clearTimeout(timer);
        return res.text().then(
          (text) => {
            let json: Record<string, unknown> | null = null;
            if (text) {
              try {
                const parsed: unknown = JSON.parse(text);
                json =
                  parsed && typeof parsed === 'object'
                    ? (parsed as Record<string, unknown>)
                    : null;
              } catch {
                json = null;
              }
            }
            return { status: res.status, ok: res.ok, json };
          },
          () => ({ status: res.status, ok: res.ok, json: null }),
        );
      })
      .catch(() => {
        if (timer) window.clearTimeout(timer);
        return { networkError: true, status: 0, ok: false, json: null };
      });
  };
}

export function apiError(res: ApiResult): Record<string, unknown> | null {
  const error = res.json && res.json.error;
  return error && typeof error === 'object' ? (error as Record<string, unknown>) : null;
}

export function apiErrorCode(res: ApiResult, fallback: string): string {
  const error = apiError(res);
  return (error && typeof error.code === 'string' && error.code) || fallback;
}
