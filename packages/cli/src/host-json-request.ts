export function parseHostOrigin(value: string, message = "Expected a Host origin."): URL {
  const origin = new URL(value);
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password ||
      origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error(message);
  }
  return origin;
}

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
