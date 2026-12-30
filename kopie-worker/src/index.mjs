import { rangeResponse } from "./range.mjs";

export default {
  async fetch(request, env) {
    const range = request.headers.get("Range");
    if (request.method !== "GET" || !range) return env.ASSETS.fetch(request);
    const file = await env.ASSETS.fetch(new Request(request.url));
    return file.ok ? rangeResponse(await file.arrayBuffer(), range) : file;
  },
};
