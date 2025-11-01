# Build web
FROM node:20 AS web
WORKDIR /app
COPY apps/client/package*.json apps/client/
RUN cd apps/client && npm ci
COPY apps/client apps/client
RUN cd apps/client && npm run build

# Build server
FROM node:20 AS srv
WORKDIR /app
COPY apps/server/package*.json apps/server/
COPY ops/secrets /app/secrets
RUN cd apps/server && npm ci
COPY apps/server apps/server
RUN rm /app/apps/server/.env

# Runtime
FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=srv /app/apps/server/ apps/server/
COPY --from=srv /app/secrets apps/secrets
COPY --from=web /app/apps/client/dist apps/client/dist
EXPOSE 3001
EXPOSE 3002
CMD ["node","apps/server/server.js"]