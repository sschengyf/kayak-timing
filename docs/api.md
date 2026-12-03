# kayak 接口

服务默认监听 `8787` 端口（`config.toml` 的 `[service] port`）。端口只绑定本机的 `127.0.0.1`：本机调试用 `http://127.0.0.1:8787`，同一台 Mac 上 Docker 里的容器（比如早报）用 `http://host.docker.internal:8787`。

代码里的 zod schema（`src/api/schemas.ts`）是唯一来源；这份文档里标了 schema 名的 JSON 示例都由测试（`src/api/docs.test.ts`）用对应的 schema 校验过。

## 通用约定

- **鉴权**：除了 `/health`，所有请求都要带 `Authorization: Bearer <KAYAK_API_TOKEN>`（`Bearer` 不分大小写），否则返回 401。路径不存在时也先检查 token。
- **时间**：ISO 8601。属于某个地点的时间用这个地点的时区和偏移（`2026-12-06T09:14:00+13:00`），调用方不用换算；其他时间（`generatedAt`、`updatedAt`、`lastRefreshAt`）是 UTC（`Z`）。
- **潮高**：`heightM` 相对最低天文潮面（LAT），单位米，和 LINZ 潮汐表一致。
- **请求体**：JSON，最多 16 KB，字段用 camelCase。不认识的字段返回 400。
- **查询参数**：只有 `GET /v1/windows` 接受；不认识的参数（比如把 `days` 写成 `day`）返回 400。
- **错误**：响应体都是一个英文说明，指出是哪个字段：

<!-- schema: ErrorResponse -->

```json
{ "error": "invalid query: days: at most 3 (forecast_days)" }
```

| 状态码 | 什么时候                                                 |
| ------ | -------------------------------------------------------- |
| 400    | 参数、路径里的地点 id 或请求体不合法；请求体不是 JSON    |
| 401    | 没有 token 或 token 不对                                 |
| 404    | 路径或地点不存在                                         |
| 405    | 这个路径不支持这个方法（响应头 `Allow` 列出支持的）      |
| 409    | 要改或删的地点在 `config.toml` 里，只能去改配置文件      |
| 413    | 请求体超过 16 KB                                         |
| 503    | `/health` 不健康；或者服务正在关闭，排队中的修改没有执行 |
| 500    | 写 `data/` 失败这类服务自己的问题，看服务日志            |

上游（NIWA、Open-Meteo、Nager.Date）失败从不导致 5xx：接口读的是快照，失败的地点标 `stale` 或 `error`。

## `GET /health`

存活检查，不需要 token。`lastRefreshAt` 是所有地点里最近一次成功刷新的时间。超过 `max_stale_hours` 没有任何地点成功时 `ok: false`，状态码 503；没有活动地点时总是 `ok: true`。

<!-- schema: HealthResponse -->

```json
{ "ok": true, "lastRefreshAt": "2026-12-04T19:00:00Z" }
```

## `GET /v1/windows`

好时段，从快照读，不在请求时取数据。参数都可选：

| 参数       | 说明                                                                                                                                      |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `location` | 只要这个地点。不存在时 404；暂停或过期时 `locations` 为空                                                                                 |
| `days`     | 1 到 `forecast_days` 的整数，默认 `forecast_days`。按地点时区的日历天算：`1` 是今天剩下的时间，`2` 是今天和明天。时段按高潮所在的那天归属 |
| `include`  | 只能是 `text`：每个时段多一个 `text`，即早报和提醒直接用的中文描述。不写时没有 `text`，其余字段完全相同                                   |

已经结束的时段不返回；暂停和过期的地点不出现。

每个地点的 `status`：

- `ok`：最近一次刷新成功；
- `stale`：最近一次刷新失败，用的是上一次的结果，`error` 是原因；
- `error`：从来没成功过、超过 `max_stale_hours` 没有成功，或者刚加还没刷新（`not refreshed yet`）。没有时段，`error` 是原因。

`error` 是英文短句（已脱敏），给日志和排查用；早报展示时用自己的中文提示。`updatedAt` 是上次成功的时间，从来没成功过时是 `null`；地点的时区还不知道（刚加、坐标还没查过）时 `timezone` 是 `null`。

顶层的 `days` 是这次返回了几天（请求的 `days`，不写时是 `forecast_days`），调用方可以用它写“未来 N 天没有合适的时段”；`restDaysOnly` 是当前是否只看休息日；`holidays` 是 `unavailable` 时公假取不到，只按周末和 `extra_rest_days` 判断。

每个时段：

| 字段                                     | 说明                                                                                                       |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `id`                                     | `<地点 id>:<高潮时间，UTC，精确到分钟>`，同一次高潮每次都一样，用来去重                                    |
| `start`、`end`                           | 窗口开始和结束（高潮前后 `before_minutes` / `after_minutes`）                                              |
| `highTide`                               | 高潮时间和潮高                                                                                             |
| `sunrise`、`sunset`                      | 高潮那天的日出日落                                                                                         |
| `startsBeforeSunrise`、`endsAfterSunset` | 窗口的一头在天黑时                                                                                         |
| `day`                                    | `type` 是 `rest_day` 或 `workday`；休息日的 `reason` 是 `weekend`、`holiday`（带 `holidayName`）或 `extra` |
| `windKmh`、`maxGustKmh`                  | 窗口内风速范围、最大阵风                                                                                   |
| `windFrom`                               | 窗口内出现过的风向（八方位，风的来向），按时间顺序去重                                                     |
| `maxPrecipPct`                           | 最高降水概率                                                                                               |
| `airTempC`                               | 气温范围；没有数据时 `null`                                                                                |
| `minVisibilityM`                         | 最低能见度；天气模型没有能见度时 `null`，同时 `checks.visibility` 是 `unavailable`                         |
| `weatherCodes`                           | 出现过的天气代码（Open-Meteo 的 WMO 代码），按时间顺序去重                                                 |
| `hours`                                  | 逐小时明细，覆盖窗口的每个整点                                                                             |
| `text`                                   | 只在 `include=text` 时有                                                                                   |

`GET /v1/windows?include=text` 的响应：

<!-- schema: WindowsResponse -->

```json
{
  "generatedAt": "2026-12-04T19:00:00Z",
  "days": 3,
  "restDaysOnly": true,
  "holidays": "ok",
  "locations": [
    {
      "id": "browns-bay",
      "name": "Browns Bay",
      "timezone": "Pacific/Auckland",
      "status": "ok",
      "updatedAt": "2026-12-04T19:00:00Z",
      "windows": [
        {
          "id": "browns-bay:2026-12-05T21:14Z",
          "start": "2026-12-06T09:14:00+13:00",
          "end": "2026-12-06T11:14:00+13:00",
          "highTide": { "time": "2026-12-06T10:14:00+13:00", "heightM": 3.1 },
          "sunrise": "2026-12-06T05:58:00+13:00",
          "sunset": "2026-12-06T20:31:00+13:00",
          "startsBeforeSunrise": false,
          "endsAfterSunset": false,
          "day": { "type": "rest_day", "reason": "weekend" },
          "windKmh": { "min": 7, "max": 9 },
          "maxGustKmh": 18,
          "windFrom": ["SW", "S"],
          "maxPrecipPct": 10,
          "airTempC": { "min": 17, "max": 19 },
          "minVisibilityM": 24000,
          "weatherCodes": [1, 2],
          "checks": { "visibility": "ok" },
          "text": "🛶 周日 09:14–11:14 Browns Bay 适合划船\n高潮 10:14（3.1 m）\n风 7–9 km/h，西南转南，阵风最大 18 km/h\n大致晴朗转局部多云，降水概率最高 10%，17–19°C，能见度 24 km",
          "hours": [
            {
              "time": "2026-12-06T09:00:00+13:00",
              "windKmh": 7,
              "gustKmh": 15,
              "windFromDeg": 220,
              "windFrom": "SW",
              "precipPct": 5,
              "weatherCode": 1,
              "visibilityM": 24000,
              "airTempC": 17
            }
          ]
        }
      ]
    },
    {
      "id": "devonport-navy-base",
      "name": "Devonport Navy Base",
      "timezone": "Pacific/Auckland",
      "status": "stale",
      "updatedAt": "2026-12-04T17:00:00Z",
      "error": "tides: NIWA: HTTP 503",
      "windows": []
    }
  ]
}
```

## `GET /v1/locations`

全部地点，包括暂停和过期的：

<!-- schema: LocationsResponse -->

```json
{
  "locations": [
    {
      "id": "browns-bay",
      "name": "Browns Bay",
      "latitude": -36.716,
      "longitude": 174.75,
      "timezone": "Pacific/Auckland",
      "timezoneSource": "coordinates",
      "tideSource": "niwa",
      "minTideM": null,
      "avoidWindFrom": [],
      "thresholds": {
        "beforeMinutes": 60,
        "afterMinutes": 60,
        "maxWindKmh": 15,
        "maxGustKmh": 25,
        "maxPrecipPct": 30,
        "minVisibilityM": 2000,
        "minAirTempC": null
      },
      "source": "config",
      "state": "active",
      "expires": null
    }
  ]
}
```

- `timezone` / `timezoneSource`：配置里写了时区时来源是 `config`；否则是最近一次刷新按坐标查到的（`coordinates`）。还没查到时两者都是 `null`；暂停和过期的地点不刷新，没在配置里写时区时也是 `null`。
- `tideSource`：`null` 表示这里还没有潮汐数据源（目前只支持新西兰），这个地点在 `/v1/windows` 里是 `error`。
- `source`：`config` 来自 `config.toml`，`runtime` 是用接口加的。
- `state`：`active`、`paused`（暂停）或 `expired`（过了 `expires` 那天，按地点时区；不会自动删除）。

## `PUT /v1/locations/<id>`

新建或替换一个运行时地点。id 只能是小写字母、数字和单个 `-`，最多 40 个字符。请求体是地点的字段，不带 `id`：

<!-- schema: PutLocationBody -->

```json
{
  "name": "Hahei Beach",
  "latitude": -36.94,
  "longitude": 175.8,
  "timezone": "Pacific/Auckland",
  "maxWindKmh": 12,
  "expires": "2027-01-10"
}
```

| 字段                                                                                                         | 必填 | 说明                                                                     |
| ------------------------------------------------------------------------------------------------------------ | ---- | ------------------------------------------------------------------------ |
| `name`                                                                                                       | 是   | 最多 40 个字符，不能有换行和控制字符（会出现在早报和提醒里）             |
| `latitude`、`longitude`                                                                                      | 是   |                                                                          |
| `timezone`                                                                                                   |      | IANA 时区名；不写就按坐标查                                              |
| `expires`                                                                                                    |      | `YYYY-MM-DD`，地点时区的这一天结束后停用                                 |
| `tideSource`                                                                                                 |      | 目前只有 `niwa`；不写就按坐标选                                          |
| `minTideM`                                                                                                   |      | 最低潮高（LAT 基准）                                                     |
| `avoidWindFrom`                                                                                              |      | `[{ "from": 45, "to": 135, "maxKmh": 8 }]`，风从这些方向来时用更低的上限 |
| `beforeMinutes`、`afterMinutes`、`maxWindKmh`、`maxGustKmh`、`maxPrecipPct`、`minVisibilityM`、`minAirTempC` |      | 覆盖 `[defaults]`                                                        |

新建返回 201，替换返回 200（保留原来的暂停状态），响应体是这个地点（格式同 `GET /v1/locations` 的一项）。id 和 `config.toml` 里的地点相同时返回 409。

文件写好就返回；对这个地点的刷新在后台进行（可能要请求上游，通常几秒）。完成前它在 `/v1/windows` 里：新地点，或者替换时改了坐标、`tideSource` 或 `timezone`（当作新地点），是 `not refreshed yet`；只改了名字、阈值等时是上一次的结果。

## `PATCH /v1/locations/<id>`

暂停或恢复任何地点，包括 `config.toml` 里的：

<!-- schema: PatchLocationBody -->

```json
{ "paused": true }
```

返回这个地点。暂停时先重新计算再返回，响应之后这个地点就不在 `/v1/windows` 里了，它的数据也一并去掉；恢复时在后台刷新这个地点，完成前它是 `not refreshed yet`。状态没变时也返回 200。

## `DELETE /v1/locations/<id>`

删除一个运行时地点，连同它的缓存和快照条目。返回 204。`config.toml` 里的地点返回 409，要删就去改配置文件。

## `GET /v1/settings`、`PATCH /v1/settings`

当前生效的设置。`restDaysOnlySource` 说明值来自 `config.toml` 还是运行时切换：

<!-- schema: SettingsResponse -->

```json
{ "restDaysOnly": false, "restDaysOnlySource": "runtime" }
```

`PATCH` 切换只看休息日，写进 `data/settings.json`（重启后保持），重新计算后返回新设置：

<!-- schema: PatchSettingsBody -->

```json
{ "restDaysOnly": false }
```

## 用 curl 试

```sh
set -a; . ./.env; set +a     # 把 KAYAK_API_TOKEN 读进当前 shell，不打印出来
auth="Authorization: Bearer $KAYAK_API_TOKEN"
curl -s http://127.0.0.1:8787/health
curl -s -H "$auth" 'http://127.0.0.1:8787/v1/windows?days=2&include=text'
curl -s -H "$auth" http://127.0.0.1:8787/v1/locations
curl -s -H "$auth" -X PATCH -d '{"restDaysOnly": false}' http://127.0.0.1:8787/v1/settings
curl -s -H "$auth" -X PUT -d '{"name": "Hahei Beach", "latitude": -36.94, "longitude": 175.8}' http://127.0.0.1:8787/v1/locations/hahei
curl -s -H "$auth" -X PATCH -d '{"paused": true}' http://127.0.0.1:8787/v1/locations/hahei
curl -s -H "$auth" -X DELETE -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8787/v1/locations/hahei
```
