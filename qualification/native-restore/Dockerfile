FROM node:24-bookworm-slim
WORKDIR /app
COPY provider-dashboard/lib/backup-s3.mjs ./backup-s3.mjs
COPY qualification/native-restore/run.mjs ./run.mjs
CMD ["node", "run.mjs"]
