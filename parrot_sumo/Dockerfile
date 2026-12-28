FROM node:22-alpine
WORKDIR /app
RUN apk add --no-cache python3 py3-pip \
    && python3 -m venv /opt/sumo-python \
    && (/opt/sumo-python/bin/python -c "import telnetlib" || /opt/sumo-python/bin/pip install --no-cache-dir --no-deps standard-telnetlib==3.13.0)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY bridge.js transport.js controller.js wifi_installer.py maintenance.js control.js video.js LICENSE-wifi-AGPL-3.0 ./
CMD ["node", "/app/bridge.js"]
