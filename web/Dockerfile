FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx prisma generate && npx next build
EXPOSE 3000
CMD ["npm", "start"]
