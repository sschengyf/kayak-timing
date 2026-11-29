# 🛶 Kayak Timing

盯着预设的几个地点，按潮汐和天气算出接下来几天适合划皮划艇的时段，通过 HTTP 接口提供给早报助手（`my-morning-brief`）等调用方。设计和进度见 [PLAN.md](PLAN.md)。

> 现在是阶段 1：只有项目骨架，服务能启动和正常退出，还没有数据和接口。

## 本机开发

需要 Node 24.21.0（和 Docker 镜像一致）和 pnpm（版本由 `package.json` 的 `packageManager` 固定）：

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm test && pnpm lint && pnpm typecheck
pnpm start          # Ctrl-C 退出
```

## Docker

```sh
docker compose build
docker compose up -d
docker compose logs -f kayak    # Ctrl-C 只退出查看，服务继续运行
docker compose stop
```
