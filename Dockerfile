# 多阶段构建 Dockerfile

# 阶段 1: 构建前端
FROM --platform=$BUILDPLATFORM node:22-alpine AS frontend-builder

WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# 阶段 2: 构建后端
FROM --platform=$BUILDPLATFORM golang:alpine AS backend-builder

WORKDIR /app/server
COPY server/go.mod server/go.sum ./

# 设置 GOTOOLCHAIN 允许自动下载需要的 Go 版本
ENV GOTOOLCHAIN=auto
RUN go mod download

COPY server/ ./
COPY --from=frontend-builder /app/web/dist ./static

# 在构建机上交叉编译，共享前端构建结果和 Go 依赖。
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -o vault2fa main.go

# 阶段 3: 运行时镜像
FROM alpine:latest

# 安装 CA 证书（HTTPS 请求需要）
RUN apk --no-cache add ca-certificates tzdata

WORKDIR /app

# 复制二进制文件
COPY --from=backend-builder /app/server/vault2fa .

# 在挂载的数据目录保存品牌图标，兼容未显式设置目录的 Compose。
ENV BRAND_ICON_DIR=/app/data/brand-icons
RUN mkdir -p /app/data/brand-icons && chown nobody:nobody /app/data /app/data/brand-icons

# 使用非特权用户运行
USER nobody

# 暴露端口
EXPOSE 3000

# 健康检查
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/health || exit 1

# 运行
CMD ["./vault2fa"]

