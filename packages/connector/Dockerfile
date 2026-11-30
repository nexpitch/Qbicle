# Qbicle Connector (Docker-versie, bèta). Eén container per netwerk; kijkt alleen mee.
#
# Bouwen (vanuit de hoofdmap van de repo):
#   docker build -f packages/connector/Dockerfile -t qbicle-connector .
# Starten op een Linux-server, NAS of Raspberry Pi (met --network host, anders ziet hij het netwerk niet):
#   docker run -d --name qbicle-connector --network host --restart unless-stopped \
#     -v qbicle-connector:/data -e QBICLE_KOPPELCODE=QB-XXXXX-XXXXX qbicle-connector
#
# Zie docs/connector.md.

FROM node:22-alpine AS bouw
WORKDIR /bron
COPY . .
RUN npm ci --ignore-scripts --no-audit --no-fund \
 && node node_modules/esbuild/bin/esbuild packages/connector/src/cli.ts --bundle --platform=node --format=esm --target=node22 \
      --external:oui-data --banner:js="import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" \
      --outfile=/uit/connector.mjs \
 && mkdir -p /uit/node_modules && cp -r node_modules/oui-data /uit/node_modules/

FROM node:22-alpine
LABEL org.opencontainers.image.title="Qbicle Connector" \
      org.opencontainers.image.description="Kijkt mee in één netwerk (ARP, Bonjour, modem via UPnP) en geeft een minimaal overzicht door aan Qbicle. Geen poortscans, geen inhoud van verkeer, geen MAC-adressen naar Qbicle." \
      org.opencontainers.image.vendor="Nexpitch BV (Qbicle)"
ENV NODE_ENV=production QBICLE_DATA=/data
WORKDIR /app
COPY --from=bouw /uit/ /app/
RUN printf '#!/bin/sh\nexec node /app/connector.mjs "$@"\n' > /usr/local/bin/qbicle-connector \
 && chmod 755 /usr/local/bin/qbicle-connector \
 && mkdir -p /data && chown node:node /data && chmod 700 /data
# Geen root nodig: /proc/net/arp is leesbaar en gewone UDP-sockets volstaan (geen ping, geen ruwe sockets).
USER node
VOLUME ["/data"]
ENTRYPOINT ["qbicle-connector"]
CMD ["start"]
