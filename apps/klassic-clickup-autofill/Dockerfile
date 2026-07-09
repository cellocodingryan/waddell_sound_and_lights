FROM node:20-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev
RUN npx playwright install --with-deps chromium

COPY server.js ./
COPY public ./public

EXPOSE 4320
CMD ["node", "server.js"]
