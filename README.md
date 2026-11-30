# 🛶 Kayak Timing

盯着预设的几个地点，按潮汐和天气算出接下来几天适合划皮划艇的时段，通过 HTTP 接口提供给早报助手（`my-morning-brief`）等调用方。设计和进度见 [PLAN.md](PLAN.md)。

> 现在是阶段 4：能取数据（`pnpm fetch:dry`），能算出好时段（`pnpm windows:dry`），还没有常驻刷新和接口。

## 第一次运行前

1. **配置文件**：复制示例，再按自己的情况改。

   ```sh
   cp config.example.toml config.toml
   ```

   - 四个地点的坐标是大致位置，在地图上核对后改准。
   - `[availability]` 改成你自己有空的时间段。
   - 每一项的含义见 PLAN.md 第 5 节。写错的键名、格式不对的值，启动时都会报出具体位置。

2. **密钥**：复制示例，自己填值。不要把密钥发到聊天里。

   ```sh
   cp .env.example .env
   openssl rand -hex 32    # 生成 KAYAK_API_TOKEN 的值
   ```

   `NIWA_API_KEY` 要去 NIWA 开发者门户复制。

`config.toml` 和 `.env` 都不提交 git。

## 本机开发

需要 Node 24.21.0（和 Docker 镜像一致）和 pnpm（版本由 `package.json` 的 `packageManager` 固定）：

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm test && pnpm lint && pnpm typecheck
pnpm start          # 打印设置和每个地点的摘要；Ctrl-C 退出
pnpm fetch:dry      # 用真实接口取潮汐、天气和公假，按地点时间打印出来
pnpm fetch:dry browns-bay   # 只看一个地点
pnpm windows:dry    # 用真实数据算好时段，按提醒的模板打印，并列出其他高潮被排除的原因
```

`fetch:dry` 每次都重新取天气，潮汐每个地点每天只取一次（缓存在 `data/tides/`）。用它把潮时、潮高和 LINZ 官方潮汐表对一遍：潮高是相对最低天文潮面（LAT）的高度。

配置文件和数据目录默认是当前目录下的 `config.toml` 和 `data/`，可以用环境变量 `KAYAK_CONFIG`、`KAYAK_DATA_DIR` 换位置。

## Docker

先完成上面“第一次运行前”的两步：`config.toml` 不存在时，Docker 会建一个同名的空目录。

```sh
docker compose up -d --build
docker compose logs -f kayak    # Ctrl-C 只退出查看，服务继续运行
docker compose stop
```
