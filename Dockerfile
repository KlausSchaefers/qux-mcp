# create_screens renders the HTML in Chromium: the Playwright image has its
# system libraries (alpine cannot run it). Keep the tag = the playwright version.
FROM mcr.microsoft.com/playwright:v1.63.0-noble
WORKDIR /app
COPY package.json package-lock.json ./
# npm ci runs the postinstall: the headless shell of this playwright version
RUN npm ci --omit=dev
COPY bin ./bin
COPY src ./src
COPY vendor ./vendor
ENV NODE_ENV=production PORT=8090
EXPOSE 8090
USER pwuser
CMD ["node", "bin/quant-ux-mcp.js"]
