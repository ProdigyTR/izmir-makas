FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY shared ./shared
COPY public ./public
RUN rm -rf public/dev && mkdir -p data && chown -R node:node data
USER node
ENV PORT=8080 NODE_ENV=production
EXPOSE 8080
VOLUME /app/data
HEALTHCHECK --interval=30s --timeout=4s CMD wget -qO- http://127.0.0.1:${PORT}/health || exit 1
CMD ["node", "server/index.mjs"]
