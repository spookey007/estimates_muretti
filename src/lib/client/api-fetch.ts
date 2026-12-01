"use client";

import { CSRF_COOKIE, CSRF_HEADER } from "@/lib/auth/config";

function readCsrfFromDocument(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${CSRF_COOKIE}=`));
  if (!match) return null;
  return decodeURIComponent(match.slice(CSRF_COOKIE.length + 1));
}

function offlineResponse(): Response {
  return new Response(JSON.stringify({ error: "The server did not answer." }), {
    status: 503,
    headers: { "Content-Type": "application/json" },
  });
}

async function fetchOrOffline(input: RequestInfo | URL, init: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return offlineResponse();
  }
}

export async function apiFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const csrf = readCsrfFromDocument();
  const headers = new Headers(init?.headers);

  if (csrf && init?.method && init.method !== "GET" && init.method !== "HEAD") {
    headers.set(CSRF_HEADER, csrf);
  }

  const request = { ...init, headers, credentials: "include" as const };
  let res = await fetchOrOffline(input, request);

  if (res.status === 401 && csrf) {
    const refreshed = await fetchOrOffline("/api/auth/refresh", {
      method: "POST",
      credentials: "include",
      signal: init?.signal,
    });
    if (refreshed.ok) res = await fetchOrOffline(input, request);
  }

  return res;
}
