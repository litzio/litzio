type HostJsonRequestOptions = Omit<RequestInit, "body" | "headers"> & {
  headers?: Record<string, string>;
};

export function requestHostJson(url: URL, body: unknown, options: HostJsonRequestOptions): Promise<Response> {
  return fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers, Origin: url.origin },
    body: JSON.stringify(body),
  });
}
