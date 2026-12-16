FROM node:24-alpine
WORKDIR /srv
COPY beta/ ./beta/
COPY public/ ./public/
COPY docs/site/ ./docs/site/
RUN mkdir -p /srv/sessions && chown node:node /srv/sessions && chmod 700 /srv/sessions
USER node
ENV HOST=0.0.0.0 PORT=3015
HEALTHCHECK --interval=30s --timeout=4s CMD node -e "fetch('http://127.0.0.1:3015/healthz').then(r=>process.exit(r.ok?0:1))"
CMD ["node","beta/server.mjs"]
