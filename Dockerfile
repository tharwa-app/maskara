FROM node:22-alpine
WORKDIR /app
COPY . .
ENV DATA_DIR=/data PORT=3000
RUN mkdir -p /data && chown -R node:node /data /app/public/img
USER node
VOLUME /data
EXPOSE 3000
CMD ["npm", "start"]
