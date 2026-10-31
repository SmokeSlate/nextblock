const UPSTREAM_ORIGIN = 'https://wcbapi.smke.gg';

export default {
  async fetch(request) {
    const upstream = new URL(request.url);
    upstream.protocol = 'https:';
    upstream.host = new URL(UPSTREAM_ORIGIN).host;

    const init = {
      method: request.method,
      headers: request.headers,
      redirect: 'manual',
    };
    if (!['GET', 'HEAD'].includes(request.method)) init.body = request.body;

    return fetch(new Request(upstream, init));
  },
};
