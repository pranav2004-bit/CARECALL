# CareCall — single container: the API serves the built web portal on the same origin.
# Build:  docker build -t carecall .
# Run:    docker run -p 4000:4000 -e JWT_SECRET=... -e DATABASE_URL=... carecall

FROM node:24-alpine AS web
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
# Set VITE_SHOW_DEMO=true at build time only for demo deployments.
ARG VITE_SHOW_DEMO=false
ENV VITE_SHOW_DEMO=$VITE_SHOW_DEMO
RUN npm run build

FROM node:24-alpine AS api
WORKDIR /app/server
ENV NODE_ENV=production
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY server/src ./src
COPY server/scripts ./scripts
COPY --from=web /app/client/dist /app/client/dist
RUN mkdir -p data uploads && chown -R node:node /app
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://localhost:4000/api/health || exit 1
CMD ["node", "src/index.js"]
