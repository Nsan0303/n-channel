FROM node:22.22.0-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
  openssl \
  locales \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/* \
  && localedef -i ja_JP -c -f UTF-8 -A /usr/share/locale/locale.alias ja_JP.UTF-8
RUN npm install -g htpasswd@2.4.6

ENV LANG=ja_JP.UTF-8
ENV TZ=Asia/Tokyo
ENV NODE_ENV=production

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .
RUN npx prisma generate

USER node
EXPOSE 8000
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node index.js"]
