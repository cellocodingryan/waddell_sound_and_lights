# Build web
FROM node:20 AS web
WORKDIR /app
COPY apps/client/package*.json apps/client/
RUN cd apps/client && npm ci
COPY apps/client apps/client
COPY apps/shared apps/shared
RUN cd apps/client && npm run build

# Build server
FROM node:20 AS srv
WORKDIR /app
COPY apps/server/package*.json apps/server/
RUN cd apps/server && npm ci
COPY apps/server apps/server
RUN rm /app/apps/server/.env

# Runtime
FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium ffmpeg fonts-liberation imagemagick \
  && sed -i 's/name="memory" value="[^"]*"/name="memory" value="1GiB"/' /etc/ImageMagick-6/policy.xml \
  && sed -i 's/name="map" value="[^"]*"/name="map" value="2GiB"/' /etc/ImageMagick-6/policy.xml \
  && sed -i 's/name="width" value="[^"]*"/name="width" value="64KP"/' /etc/ImageMagick-6/policy.xml \
  && sed -i 's/name="height" value="[^"]*"/name="height" value="64KP"/' /etc/ImageMagick-6/policy.xml \
  && sed -i 's/name="area" value="[^"]*"/name="area" value="512MP"/' /etc/ImageMagick-6/policy.xml \
  && sed -i 's/name="disk" value="[^"]*"/name="disk" value="4GiB"/' /etc/ImageMagick-6/policy.xml \
  && rm -rf /var/lib/apt/lists/*
ENV CHROME_PATH=/usr/bin/chromium
COPY --from=srv /app/apps/server/ apps/server/
COPY apps/shared apps/shared
COPY --from=web /app/apps/client/dist apps/client/dist
EXPOSE 3000
CMD ["node","apps/server/server.js"]
