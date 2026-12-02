FROM node:20-alpine

# Install build toolchain (for native addons like better-sqlite3), system utilities, python3, OpenCV, Tesseract OCR, librsvg and Python dependencies
RUN apk add --no-cache \
    build-base \
    curl \
    ssmtp \
    librsvg \
    python3 \
    py3-pip \
    py3-requests \
    py3-numpy \
    py3-pillow \
    tesseract-ocr \
    tesseract-ocr-data-eng \
    tesseract-ocr-data-rus \
    tesseract-ocr-data-ukr && \
    pip install --no-cache-dir --break-system-packages pytesseract && \
    apk add --no-cache py3-opencv

WORKDIR /app

COPY package*.json ./
RUN npm ci || npm install

COPY . .
COPY docs ./docs

RUN npm run build

EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000

CMD ["npm", "start"]