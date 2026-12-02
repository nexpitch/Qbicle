# Qbicle scanner en API als container. Draait lokaal en later op EU-hosting.
# Bouwen:  docker build -t qbicle-scanner .
# Scannen: docker run --rm qbicle-scanner voorbeeld.nl
# API:     zie de service 'api' in docker-compose.yml
FROM node:25-alpine
# Beveiligingsupdates van Alpine meenemen die nog niet in de node-image zitten (bijv. OpenSSL).
RUN apk upgrade --no-cache

# Beveiligingsupdates van Alpine (bijv. openssl) meenemen, ook als het node-image nog niet is bijgewerkt.
RUN apk upgrade --no-cache

# Beveiligingsupdates van Alpine (bijv. openssl) direct meenemen, ook als de node-image nog niet is bijgewerkt.
RUN apk upgrade --no-cache

# Chromium voor de contrastmeting van de toegankelijkheidscheck (worker, QBICLE_BROWSER_CHECKS=aan).
# Alle verkeer van de browser gaat door de eigen uitgaande proxy in packages/compliance.
RUN apk upgrade --no-cache && apk add --no-cache chromium font-noto

WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/scanner/package.json packages/scanner/
COPY packages/score/package.json packages/score/
# De scanner gebruikt de kwetsbaarheidsdatabase uit packages/devices (en die packages/inventory).
COPY packages/devices/package.json packages/devices/
COPY packages/inventory/package.json packages/inventory/
COPY packages/platform/package.json packages/platform/
COPY packages/ops/package.json packages/ops/
COPY packages/koppelingen/package.json packages/koppelingen/
COPY packages/assistent/package.json packages/assistent/
COPY packages/poortscan/package.json packages/poortscan/
COPY packages/shodan/package.json packages/shodan/
COPY packages/aansluiting/package.json packages/aansluiting/
COPY packages/worker/package.json packages/worker/
COPY packages/compliance/package.json packages/compliance/
COPY packages/connector/package.json packages/connector/
COPY packages/help/package.json packages/help/
COPY packages/pentest/package.json packages/pentest/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/cockpit/package.json apps/cockpit/
# Alleen wat in productie draait: geen devDependencies (typescript, vitest).
# tsx draait de TypeScript direct en staat daarom bij dependencies.
# Daarna gaan npm, npx en corepack eruit: die zijn in productie niet nodig en
# brengen eigen (vaak verouderde) modules mee die Trivy terecht meldt.
RUN npm ci --omit=dev --ignore-scripts \
 && npm cache clean --force \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg /root/.npm

COPY tsconfig.json ./
COPY config ./config
COPY packages ./packages
COPY apps ./apps
COPY wordpress-plugin ./wordpress-plugin
RUN rm -rf packages/*/test apps/*/test

# Niet als root draaien.
USER node
ENV NODE_ENV=production
ENTRYPOINT ["node_modules/.bin/tsx", "packages/scanner/src/cli.ts"]
CMD ["--help"]
