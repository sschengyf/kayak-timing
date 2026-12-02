# 🛶 Kayak Timing

盯着预设的几个地点，按潮汐和天气算出接下来几天适合划皮划艇的时段，通过 HTTP 接口提供给早报助手（`my-morning-brief`）等调用方。设计和进度见 [PLAN.md](PLAN.md)。

> 现在是阶段 5b：`pnpm start` 常驻运行，每 `refresh_minutes` 分钟刷新一次所有地点，通过 HTTP 接口提供结果，也可以在运行时增删、暂停地点和切换设置。接口说明见 [docs/api.md](docs/api.md)。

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
pnpm start          # 常驻运行：打印地点摘要，监听 127.0.0.1:8787，立即刷新一次，之后定时刷新；Ctrl-C 退出
pnpm fetch:dry      # 用真实接口取潮汐、天气和公假，按地点时间打印出来
pnpm fetch:dry browns-bay   # 只看一个地点
pnpm windows:dry    # 用真实数据算好时段，按提醒的模板打印，并列出其他高潮被排除的原因
```

`fetch:dry` 每次都重新取天气，潮汐每个地点每天只取一次（缓存在 `data/tides/`）。用它把潮时、潮高和 LINZ 官方潮汐表对一遍：潮高是相对最低天文潮面（LAT）的高度。

配置文件和数据目录默认是当前目录下的 `config.toml` 和 `data/`，可以用环境变量 `KAYAK_CONFIG`、`KAYAK_DATA_DIR` 换位置。服务默认只监听 `127.0.0.1`（同一 Wi-Fi 下的其他设备访问不到），环境变量 `KAYAK_HOST` 可以改；端口是 `config.toml` 的 `[service] port`。

## 接口

全部接口、参数和错误见 [docs/api.md](docs/api.md)，那里也有 curl 的例子。除了 `/health` 都要带 `Authorization: Bearer <KAYAK_API_TOKEN>`。最常用的：

```sh
set -a; . ./.env; set +a     # 把 token 读进当前 shell，不打印出来
curl -s -H "Authorization: Bearer $KAYAK_API_TOKEN" 'http://127.0.0.1:8787/v1/windows?include=text'
```

同一个数据目录同时只能有一个服务在跑（`data/app.lock`）：容器在跑时本机再 `pnpm start` 会报 `another kayak instance is using this data directory` 并退出。dry 命令不拿锁，随时可以跑。如果确认没有服务在跑却还是报这个错（比如容器被强杀后改在本机启动），删掉 `data/app.lock` 即可。

## Docker

先完成上面“第一次运行前”的两步：`config.toml` 不存在时，Docker 会建一个同名的空目录。

```sh
docker compose up -d --build
docker compose ps               # 启动那轮刷新成功后 STATUS 显示 healthy
docker compose logs -f kayak    # Ctrl-C 只退出查看，服务继续运行
docker compose stop
```

- 端口只绑定在本机的 `127.0.0.1:8787`。改了 `config.toml` 的端口，要同时改 `compose.yaml` 里 `ports` 和 healthcheck 的端口。
- 同一台 Mac 上 Docker 里的容器（比如早报）用 `http://host.docker.internal:8787` 访问，和早报连 Ollama 的方法一样；kayak 和早报谁先启动都可以。
- healthcheck 调 `/health`：超过 `max_stale_hours` 没有任何地点刷新成功时显示 unhealthy（不会自动重启，只是方便发现问题）。
