export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; code: string; message: string; details?: unknown; issues?: Array<{ path: string; message: string }> };

/** Same-origin fetch that always returns a result object (never throws on HTTP errors). */
export async function callApi<T = unknown>(url: string, init: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, { ...init, credentials: "same-origin" });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-JSON body
    }
    if (res.ok) return { ok: true, status: res.status, data: json as T };
    const err = (json as { error?: { code?: string; message?: string; details?: unknown; issues?: Array<{ path: string; message: string }> } } | null)?.error;
    return {
      ok: false,
      status: res.status,
      code: err?.code ?? "HTTP_ERROR",
      message: err?.message ?? `Permintaan gagal (HTTP ${res.status}).`,
      details: err?.details,
      issues: err?.issues,
    };
  } catch {
    return { ok: false, status: 0, code: "NETWORK", message: "Server tidak terjangkau. Periksa koneksi lalu coba lagi." };
  }
}

export function jsonInit(method: string, body: unknown): RequestInit {
  return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

export function describeFailure(r: Extract<ApiResult<unknown>, { ok: false }>): string {
  if (r.status === 409) return `${r.message} Muat ulang halaman untuk melihat data terbaru.`;
  if (r.issues?.length) return `${r.message} ${r.issues.map((i) => `${i.path}: ${i.message}`).join("; ")}`;
  return r.message;
}
