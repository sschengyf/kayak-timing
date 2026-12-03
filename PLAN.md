# 划船时机助手 实现计划（TypeScript）

> 给 Claude Code：本计划分三批。**第一批**（阶段 1–5）在本仓库把 kayak-timing 重建成一个常驻的 HTTP 服务；**第二批**（阶段 6–7）在 `my-morning-brief` 仓库里接入它（早报小节和主动提醒），开始前先把对应阶段写进那边的 PLAN.md 并请用户审阅；**第三批**（阶段 8）支持新西兰以外的潮汐，等用户真要去海外度假前再做。第 8 节的想法暂不做。一次只做一个阶段，验收标准都满足、用户亲自试过之后再进入下一阶段。遇到本文没写清的细节，选最简单、可测试的做法，并写进本文。

## 1. 目标

一个常驻的小服务，**盯着用户预设的几个地点**，算出接下来几天里适合划皮划艇的时段，通过 HTTP 接口提供给别的程序，第一个使用者是早报助手（`my-morning-brief`）：

- 早报里多一节“🛶 划船”，列出未来几天的好时段；
- 出现新的好时段时，早报通过已有的 Discord / Telegram 机器人**主动提醒**；提醒可以在早报里用命令关掉。

**判断用规则，不用大模型**：潮汐、风、雨、天亮与否都是数字，规则更准、可测试、可解释。**展示也不经过大模型**：早报小节和提醒消息都由代码按同一个模板生成，原样发出，模型不改写其中的数字（2026-11-29 用户决定）。

**语言**（2026-11-29 用户决定）：代码、注释、日志、接口的错误信息、启动报错都用英文；只有会发到聊天里的文字用中文，也就是模板生成的 `text`，以及早报里的提示（如“划船数据获取失败”）。文档（README、PLAN.md）用中文。

**不做**（这一版）：自己发消息（发送统一由早报负责）、多用户、网页界面、浪高和水流（见第 8 节）。新西兰以外的地点第一批只留好接口，潮汐数据在第三批接入。

**以后会去海外度假**（2026-11-29 用户提出）：加一个当地坐标就能用。第一批就做到：时区按坐标自动得到、潮汐数据源可以按地点替换、海外地点的时间注明“当地时间”、度假地点可以设到期日、家附近的地点可以暂停。休息日始终按用户自己的日历（新西兰公假）算，不按地点所在国家：度假时用 `/kayak workdays on` 或 `extra_rest_days` 即可。

### 什么是“好时段”

对每个地点：

1. 取未来 `forecast_days` 天（默认 3）里的每一次**高潮**。
2. 以高潮为中心得到一个时间窗口 `[高潮 − before, 高潮 + after]`（默认前后各 60 分钟）。
3. **高潮在白天**：高潮时间在当天日出和日落之间（含端点），日出前和日落后的高潮直接排除。窗口本身**可以跨过日出或日落**，这时接口标记 `startsBeforeSunrise` / `endsAfterSunset`，提醒和早报里写上日出或日落时间，由用户自己决定。按这个地点的时区逐日判断。（2026-11-29 用户决定，替代先前“整个窗口在白天”“日落前 1 小时结束”“窗口在白天开始”几种写法；这也是原代码本来想做、但因为 bug 没生效的规则。）
4. **只看休息日**（开关 `rest_days_only`，默认开，2026-11-29 用户要求：工作日大概率没时间）：开着时，高潮所在那天（按地点时区）不是休息日就排除。休息日 = 周六、周日 + 新西兰公假（含地区性的周年纪念日，按 `holiday_region`，默认奥克兰）+ 用户在 `extra_rest_days` 里列的日期（自己请假的日子）。开关在 `config.toml` 里给默认值，运行时可以通过接口切换（早报里 `/kayak workdays on|off`），比如休假那一周临时打开工作日。
5. 窗口**整段落在用户的某个可用时间段里**（`[availability]`，按“工作日 / 休息日”两类配置，公假和请假的日子用休息日的时间段，见第 5 节；不配置就是全天可用）。
6. 高潮的潮高 ≥ `min_tide_m`（可选，默认不限；小潮时浅水区可能还露着泥滩）。**只能写在单个地点里**，不能放进 `[defaults]`：潮高因地点和基准面而异，第三批的海外数据源基准面也不同，全局值没有意义（zod 校验拒绝）。
7. 窗口覆盖到的每个整点都满足（“覆盖到的整点”指从 `floor(start)` 到 `ceil(end)` 的所有整点，两端都含；例如 09:14–11:14 检查 09、10、11、12 点。偏严格，对安全有利）：
   - 持续风速 ≤ `max_wind_kmh`（默认 15），阵风 ≤ `max_gust_kmh`（默认 25）；
   - 风向落在地点的某个 `avoid_wind_from` 扇区里时，风速改用这个扇区更低的上限（默认没有扇区，即风向不限；用户以后按经验补）；
   - 降水概率 ≤ `max_precip_pct`（默认 30）；
   - **没有雷暴**（天气代码 95、96、99）：安全条件，固定不可配置；
   - 能见度 ≥ `min_visibility_m`（默认 2000，港湾里有渡轮，雾天危险）；
   - 气温 ≥ `min_air_temp_c`（可选，默认不限）。

全部满足就是一个好时段。阈值有全局默认值，每个地点可以覆盖。风、阵风、降水和窗口长度的默认值 2026-11-29 用户确认（原代码是高潮前后 30 分钟、只看风速 < 15 km/h、窗口里有一个小时达标就算）；可用时间段、风向、雷暴、能见度、潮高、气温也是同一天按讨论加入的。

缺数据的小时视为不达标，只有一个例外：如果天气模型在这个地点根本不提供能见度（阶段 3 确认），这项检查跳过，并在接口里注明 `checks.visibility = "unavailable"`，不让所有时段都变成不合适。

高潮前后正好是平潮、水流最小的时候，所以“风和潮流方向相反时浪变陡”的问题在这个窗口里基本避开了，不单独判断。

### 预设地点

2026-11-29 用户确认的四个地点。坐标是大致位置，阶段 2 写进 `config.example.toml` 前请用户在地图上核对：

| id                    | 名称                | 纬度    | 经度    |
| --------------------- | ------------------- | ------- | ------- |
| `devonport-navy-base` | Devonport Navy Base | -36.830 | 174.790 |
| `greenhithe-wharf`    | Greenhithe Wharf    | -36.769 | 174.662 |
| `browns-bay`          | Browns Bay          | -36.716 | 174.750 |
| `hahei-beach`         | Hahei Beach         | -36.837 | 175.807 |

四个地点都不写时区，按坐标自动得到（`Pacific/Auckland`，见第 2 节天气数据源）。Hahei Beach 在科罗曼德半岛东岸，是用户特意加的**测试地点**：离奥克兰远、面向外海，潮时和天气都和奥克兰的三个地点明显不同，用来验证每个地点各自取数、各自判断是否正确。它更受涌浪影响，第一批不判断浪高（见第 8 节）；也不为它单独设提醒提前量（2026-11-29 用户决定）。Greenhithe 在上游港湾里，阶段 3 要比较 NIWA 在这个坐标给出的潮时和官方潮汐表（LINZ）差多少；差得多时考虑给地点加一个潮时修正（分钟）。修正只影响窗口和显示的时间，**时段 id 仍按修正前的 NIWA 时间生成**，改修正值时不会把所有时段当成新的再提醒一遍。

## 2. 技术栈

和早报保持一致，减少要记的东西：

| 用途      | 选择                                                 | 说明                                                     |
| --------- | ---------------------------------------------------- | -------------------------------------------------------- |
| 运行时    | Node.js 24，`tsx` 直接运行                           | Docker 镜像 `node:24.x.y-slim`（实施时取当时的确切版本） |
| 语言      | TypeScript strict，ESM                               |                                                          |
| HTTP 服务 | Node 自带 `node:http`                                | 只有几个接口，不引入框架                                 |
| 时区      | `luxon`                                              |                                                          |
| 配置      | `smol-toml` + `zod`                                  |                                                          |
| 测试      | `vitest`，`TZ=UTC` 和 `TZ=Pacific/Auckland` 各跑一遍 | 网络请求全部 mock，用录下来的真实响应做 fixture          |
| 代码风格  | `eslint`（含模块边界规则）+ `prettier`               |                                                          |

数据源：

- **潮汐数据源可替换**：`sources/tides` 对外只有一个接口 `TideSource`（`fetchTides(location, range)`，和其他数据源一样返回 `{ ok: true, data } | { ok: false, reason }`，`data` 里是高低潮列表 `extremes`），每个地点按坐标自动选用：落在 NIWA 覆盖范围（纬度 -53 到 -29，经度 160 到 180 或 -180 到 -175；阶段 3 用真实请求确认，范围外 NIWA 返回 422）里的用 NIWA，其他地方第一批返回 `{ ok: false, reason: "tides not supported at this location yet" }`，这个地点标 `error`，其他地点照常。地点也可以写 `tide_source = "niwa"` 手动指定，覆盖自动选择。第三批加全球数据源时只加一个实现。
- **潮汐：NIWA Tides API**（`https://api.niwa.co.nz/tides/data`，需要 `NIWA_API_KEY`），只覆盖新西兰。潮汐是天文计算，结果不会变，所以**每个地点每天只取一次**，一次取 7 天，缓存在 `data/` 里，用量很小。阶段 3 用真实请求确认（2026-11-30）：
  - **额度**：每 10 分钟 100 次（响应头 `x-niwa-quota-*`），4 个地点每天 4 次，远远够用。
  - **格式**：不带 `interval`（即 `interval=0`）时只返回高低潮点，时间精确到分钟（UTC，`2026-12-01T00:28:00Z`），潮高单位米；不标高潮还是低潮，按和相邻点比较得出。带 `interval=60` 时是等间隔数据。我们只用高低潮点，不需要自己找局部最大值。
  - **稳定**：起点相差一天的两次请求，重叠部分的高低潮时间和潮高完全相同，所以时段 id 稳定。
  - `startDate` 按新西兰日期理解（`2026-12-01` 返回的起点是 `2026-11-30T11:00Z`，即新西兰 12 月 1 日 0 点）；不写 `datum` 时默认就是 `LAT`。
  - 错误：key 不对是 401，参数越界是 422（带说明，如 `Latitude must be between -53 and -29`）。
- NIWA 的请求参数固定：
  - **起点是新西兰时间的当天**（`startDate`，NIWA 按新西兰日期理解），`numberOfDays=7`，不带 `interval`。潮汐的“当天”和缓存的日期因此都按新西兰时间算，不依赖地点的时区。查塔姆群岛比新西兰本岛快 45 分钟，当地 0:00–0:45 的潮会缺，但那是日出前，本来就不算；
  - **明确指定 `datum`**，用 `LAT`（最低天文潮面，NIWA 的默认值；LINZ 潮汐表用的海图基准面在奥克兰也接近它，用户在阶段 3 对照潮汐表确认），潮高才能和潮汐表对照、`min_tide_m` 才有意义。
- 潮汐缓存按地点存（`data/tides/<地点 id>.json`），覆盖 7 天：NIWA 暂时取不到时，只要缓存还覆盖预报范围就继续用，不算失败。缓存里同时记下请求时的**坐标、数据源和基准面**，读缓存时任何一项和地点当前的设置不一致（比如用户核对后改了坐标）就当没有缓存、重新获取。
- **天气：Open-Meteo**（`/v1/forecast`，免费，不需要 key，和早报用的是同一家）。用它替换 AccuWeather（免费版只有 12 小时，key 还放在 http 的 query 里），日出日落也不再需要 `sunrise-sunset-js`。逐小时取 `wind_speed_10m`、`wind_direction_10m`、`wind_gusts_10m`、`precipitation_probability`、`weather_code`、`visibility`、`temperature_2m`，逐日取 `sunrise`、`sunset`。阶段 3 确认：四个地点（以及悉尼、檀香山）都返回能见度，逐小时数据从地点时区的当天 0 点开始，没有空值。天气**多取 1 天**（`forecast_days + 1`），只在前 `forecast_days` 天里找高潮：最后一天傍晚的窗口末尾可能落到第二天的整点，缺那一小时就会被判成不达标。每个地点最近一次成功取到的原始天气存成 `data/weather/<地点 id>.json`（带取数时间、坐标和时区），供重新计算使用（见第 3 节）。请求固定带 `timezone=auto&timeformat=unixtime`：
  - `timeformat=unixtime` 让所有时间都是 UTC 时间戳，和时区参数无关（不带它时返回的是不带偏移的本地时间字符串，按运行环境的时区解析就会差 13 小时）；内部一律用 UTC 时间戳，只在输出时转成地点时区。
  - `timezone=auto` 让响应带上**按坐标得到的时区名**（如 `Pacific/Auckland`）。地点没写 `timezone` 时就用它（2026-11-29 用户决定：按坐标查时区是查确定的事实，不是猜）；写了就以写的为准，两者不一致时记一条警告（多半是坐标填错，比如经纬度写反），只在第一次发现或情况变化时记，不每次刷新都记。
  - 按坐标得到的时区存在 `data/timezones.json`（地点 id → 时区和当时的坐标），不放进快照（快照损坏会被丢弃）；坐标变了就重新获取。第一次取天气成功之前这个地点标 `error`，原因 `timezone unknown`；这期间 `expires` 按 `home_timezone` 判断。
  - 天气和潮汐互不依赖（潮汐的起点按新西兰时间算，见上），每轮刷新按“天气 → 潮汐”的顺序取即可。按天的日出日落和逐小时数据按**坐标得到的时区**的 0 点对齐；地点写了不同的 `timezone` 时会有偏差，但这种情况本来就会记警告（多半是坐标写错）。
- **公假：Nager.Date**（`https://date.nager.at/api/v3/PublicHolidays/<年>/NZ`，免费，不需要 key）。每年取一次，缓存在 `data/`；地区性的假日（如 Auckland Anniversary Day）靠返回里的 `counties` 字段按 `holiday_region` 筛选，阶段 3 确认（2026-11-30）：地区性假日 `global: false`，`counties` 里列出适用地区（Auckland Anniversary Day 是 `NZ-AUK`、`NZ-NTL`、`NZ-WKO`、`NZ-GIS`、`NZ-BOP`），全国性假日 `counties: null`；日期是实际放假的那天（周末顺延后的周一，如 2026 年 Anzac Day 是 4 月 27 日），2026 和 2027 年的 Matariki（7 月 10 日、6 月 25 日）和政府公布的一致。国家代码从 `holiday_region` 的前缀得到（`NZ-AUK` → `NZ`）。取不到时只按周末和 `extra_rest_days` 判断，接口里注明 `holidays: "unavailable"`，不影响其他判断。

## 3. 架构

模块从底层到上层：`infra → settings → locations → sources → windows → watcher → api → app`。

| 模块         | 职责                                                                                                                                                                                                              |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `infra/`     | 配置加载和校验、日志（统一脱敏）、`writeFileAtomic`                                                                                                                                                               |
| `settings/`  | 和地点无关的用户设置：可用时间段、休息日规则、`rest_days_only` 开关（配置给默认值，运行时的切换存在 `data/settings.json`，优先于配置）                                                                            |
| `locations/` | 地点和阈值：读 `config.toml` 里的预设，读写 `data/locations.json` 里运行时加的地点和所有地点的暂停状态，合并成一个列表；过了到期日和暂停的地点不参与计算                                                          |
| `sources/`   | `tides/`（NIWA，按天缓存）、`weather/`（Open-Meteo）、`holidays/`（Nager.Date，按年缓存）；只负责取数据和解析，返回 `{ ok, ... }`，从不抛错                                                                       |
| `windows/`   | **纯函数**：找高潮、建窗口、判断白天、休息日和天气、生成时段 id。输入数据、设置和 `now`，输出好时段列表                                                                                                           |
| `watcher/`   | 定时（默认每 60 分钟，可配置）对每个地点取数据、算时段，把结果写进 `data/snapshot.json`。快照在内存里只有一份，所有刷新和重算（启动、定时、增删地点、切换设置）**排队依次执行**，每次结束后整体写盘，不会互相覆盖 |
| `api/`       | HTTP 接口：鉴权、参数校验、从快照读结果；新增、恢复地点后通知 watcher 立即刷新这个地点（缓存够新就不请求上游）；切换设置、暂停地点后重新计算（不请求上游）                                                        |
| `app/`       | 启动（加载快照、立即刷新）、接线、SIGTERM 时停止接受请求、等正在进行的刷新结束（最多 10 秒）后退出                                                                                                                |

```mermaid
flowchart LR
  timer[watcher 定时] --> tides[sources/tides<br/>NIWA，按天缓存]
  timer --> weather[sources/weather<br/>Open-Meteo，存原始数据]
  timer --> holidays[sources/holidays<br/>Nager.Date，按年缓存]
  tides --> win[windows<br/>纯函数]
  weather --> win
  holidays --> win
  win --> snap[(data/snapshot.json)]
  snap --> api[api<br/>GET /v1/windows]
  brief[早报<br/>小节 + 每 30 分钟轮询] -->|Bearer token| api
```

**接口读快照，不在请求时取数据**：响应快，上游挂了也能返回上一次的结果。

**重新计算不请求上游**：切换设置、暂停地点后的重新计算用 watcher 内存里每个地点最近一次成功取到的潮汐、天气和公假（取的时候已经走过缓存）。保存的是全部逐小时天气（不只是好时段的那几个小时），所以打开工作日后，原来被过滤掉的工作日时段也能马上算出来。重启后内存是空的，启动那轮刷新会从磁盘缓存把数据读回来。

**启动时**先拿 `data/app.lock`（见下面“单实例”），再加载快照（接口立刻有结果可返回），然后马上排队做一次全量刷新：改了 `config.toml`（阈值、可用时间段、地点）重启后立即生效，不用等 60 分钟。天气缓存的年龄不到 `refresh_minutes` 的地点只重新计算，不请求上游。

**单实例**：服务启动时在 `data/` 下拿 `app.lock`，拿不到就退出并说明 `another kayak instance is using this data directory`（比如容器在跑时又在本机 `pnpm start`）。`fetch:dry`、`windows:dry` 不拿锁，也不写快照和设置，只读；它们可以写缓存（原子写入，内容相同，同时写无害）。

**定时用墙上时钟**：watcher 每分钟检查一次“距离上次刷新是否已到 `refresh_minutes`”，而不是设一个 60 分钟的长定时器。Mac 睡眠时 Docker 虚拟机暂停，醒来后一分钟内就会刷新，早报不会因为夜里睡眠拿到 `error`。`stale` / `error` 也按“上次成功的时间”和墙上时钟判断。

**失败只影响自己那一部分**：

- 数据源失败时，60 秒后重试一次，再失败就等下一轮，一次网络抖动不会让数据旧一个小时。
- 某个地点的某个数据源仍然失败时，这个地点保留上一次的时段，标记 `stale` 并带上原因和上次成功的时间；其他地点照常。
- 超过 `max_stale_hours`（默认 6）还没成功，这个地点的时段清空，`status` 改为 `error`，不再拿过时的预报当真。
- 接口返回前用传入的 `now` 过滤掉已经结束的时段，所以 `stale` 时也不会返回过去的时段。
- 接口从不因为上游失败返回 5xx。

**快照和地点列表保持一致**：启动时读到的快照里如果有已不在地点列表里的地点（比如从 `config.toml` 删了），过滤掉；删除运行时地点时，同时删掉它的快照条目和潮汐缓存。

**日志**：每次刷新给每个地点记一行（拿到几次高潮、得出几个时段、失败原因），不含密钥；第二天早上能看出前一晚哪里出了问题。

### 时段 id

`<地点 id>:<高潮时间，UTC，精确到分钟>`，例如 `browns-bay:2026-12-05T21:14Z`。早报靠它去重，同一个时段只提醒一次。它要求同一次高潮每次算出的时间都一样，这由第 2 节固定的 NIWA 请求参数保证，并有测试：起点相差一天的两次请求，重叠那天的高潮 id 相同。

## 4. 接口（`/v1`）

所有请求都要带 `Authorization: Bearer <KAYAK_API_TOKEN>`，否则返回 401（地点是私人信息）。`/health` 除外。接口定义写在 `docs/api.md`；代码里的 zod schema 是唯一来源，测试保证文档里的示例能通过 schema 校验。

| 方法和路径                                            | 作用                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                                         | 存活检查，返回 `{ ok: true, lastRefreshAt }`（最近一次成功刷新的时间）；Docker healthcheck 用它，超过 `max_stale_hours` 没有成功刷新时 `ok: false`                                                                                                                                                                                             |
| `GET /v1/windows?location=<id>&days=<n>&include=text` | 好时段。参数都可选：不写 `location` 就是全部地点；`days` 取 1 到 `forecast_days`，默认等于 `forecast_days`，按地点时区的日历天算：`days=1` 是今天剩下的时间，`days=2` 是今天和明天，以此类推；`include=text` 时每个时段在数据之外多一个 `text` 字段（模板生成的中文描述），不写就只返回数据（2026-11-29 用户决定）。`include` 的其他值返回 400 |
| `GET /v1/locations`                                   | 全部地点和生效的阈值，带 `source: "config" \| "runtime"`、生效的时区和来源（`timezoneSource: "config" \| "coordinates"`）、潮汐数据源、`state: "active" \| "paused" \| "expired"`、`expires`                                                                                                                                                   |
| `PUT /v1/locations/<id>`                              | 新建或替换一个运行时地点，`timezone` 和 `expires`（YYYY-MM-DD，按地点时区当天结束后停用）可选；id 和配置文件里的地点重名时返回 409                                                                                                                                                                                                             |
| `PATCH /v1/locations/<id>`                            | 暂停或恢复任何地点（包括配置里的）：`{ "paused": true \| false }`；状态存在 `data/locations.json`，立即重新计算                                                                                                                                                                                                                                |
| `DELETE /v1/locations/<id>`                           | 删除一个运行时地点。配置文件里的地点返回 409，提示去改 `config.toml`（显式，不悄悄屏蔽）                                                                                                                                                                                                                                                       |
| `GET /v1/settings`                                    | 当前生效的设置：`restDaysOnly`，以及它来自配置还是运行时切换                                                                                                                                                                                                                                                                                   |
| `PATCH /v1/settings`                                  | 运行时修改设置，目前只有 `{ "restDaysOnly": true \| false }`；写进 `data/settings.json`，立即重新计算                                                                                                                                                                                                                                          |

**输入限制**（都在 zod schema 里）：请求体最多 16 KB；地点 id 只能是小写字母、数字和 `-`，最多 40 个字符；`name` 最多 40 个字符，不能有换行和控制字符（它会出现在早报和提醒里）；坐标在合法范围内；`timezone` 必须是 IANA 时区名。不合法时返回 400 和英文说明（指出是哪个字段）。

`GET /v1/windows?include=text` 响应示例（不带 `include=text` 时没有 `text` 字段，其余相同）：

```json
{
  "generatedAt": "2026-12-04T19:00:00Z",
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
    }
  ]
}
```

`day.type` 是 `rest_day` 或 `workday`；休息日的 `reason` 是 `weekend`、`holiday`（多一个 `holidayName`，如 `"Auckland Anniversary Day"`）或 `extra`（用户列的日期）。响应顶层另有 `restDaysOnly` 和 `holidays: "ok" | "unavailable"`。

`status` 是 `ok`、`stale`（用的是上一次的结果）或 `error`（超过 `max_stale_hours`，没有时段）；后两种多一个 `error` 字段（英文短句，已脱敏；早报展示时用自己的中文提示，不直接转发它）。时间都用这个地点的时区和偏移输出，调用方不用自己换算。地点时区和用户的 `home_timezone` 不同时，`text` 里注明“当地时间”。暂停和过期的地点不出现在 `/v1/windows` 里。过期的地点不会自动删除（显式，由用户删），只是不再计算。`highTide.heightM` 相对第 2 节选定的基准面（`docs/api.md` 写明是哪个）。

每个时段既有**汇总**（风速范围、最大阵风、窗口内出现过的风向按时间顺序去重、气温范围、最低能见度、出现过的天气代码），也有**逐小时明细** `hours`，调用方可以只显示汇总，也可以列出每小时的情况。风向同时给度数和八方位（N、NE、E、SE、S、SW、W、NW），八方位由度数换算，是这一处的唯一来源。天气代码是 Open-Meteo 的 WMO 代码。请求带 `include=text` 时，每个时段另有 `text`：按统一模板生成的中文描述（`formatWindow`，见阶段 4），提醒和早报都直接用它，天气代码的中文描述也在 kayak 这边转换。数据总是返回，`text` 只是可选的附加字段，所以响应只有一种结构；以后要别的模板（比如英文）再加参数，不影响现有调用方。

## 5. 配置和数据

`config.toml`（不提交，提交 `config.example.toml`；容器里只读挂载）：

```toml
[user]
home_timezone = "Pacific/Auckland"   # 用户自己的时区；地点时区和它不同时，显示“当地时间”

[service]
port = 8787
refresh_minutes = 60
forecast_days = 3
max_stale_hours = 6   # 超过这么久没有成功刷新，这个地点的时段清空

[defaults]            # 每个地点都可以覆盖
before_minutes = 60
after_minutes = 60
max_wind_kmh = 15
max_gust_kmh = 25
max_precip_pct = 30
min_visibility_m = 2000
# min_air_temp_c = 12    # 可选，默认不限
# min_tide_m 不能写在这里，只能写在单个地点里

[rest_days]
rest_days_only = true            # 默认值；早报里 /kayak workdays on|off 可以临时切换
holiday_region = "NZ-AUK"        # 地区性公假按这个地区算（奥克兰周年纪念日等）
extra_rest_days = []             # 自己请假的日子，如 ["2026-12-24", "2026-12-29"]

# 用户什么时候有空，按地点的时区。公假和 extra_rest_days 用 rest_day 的时间段。
# 整节不写就是全天可用；只写了一类时，另一类全天可用。
# rest_days_only 开着时 workday 不起作用。
[availability]
workday = ["06:00-08:30", "17:00-21:00"]
rest_day = ["00:00-24:00"]

[[locations]]
id = "devonport-navy-base"      # 小写字母、数字和 -
name = "Devonport Navy Base"
latitude = -36.830
longitude = 174.790
# timezone = "Pacific/Auckland"  # 可选，不写就按坐标自动得到
# tide_source = "niwa"           # 可选，不写就按坐标自动选
# min_tide_m = 2.5               # 可选，默认不限；相对第 2 节选定的基准面
# 风从这些方向吹来时用更低的风速上限；度数按风的来向，顺时针，可以跨过 0°（如 from = 315, to = 45）。
# 默认不写，即风向不限。
# avoid_wind_from = [{ from = 45, to = 135, max_kmh = 8 }]
# 另外三个地点见第 1 节“预设地点”
```

**密钥放在项目根目录的 `.env`**（已在 `.gitignore` 里，不提交；提交的是只有变量名的 `.env.example`）：

```sh
NIWA_API_KEY=...        # NIWA 开发者门户里的 key
KAYAK_API_TOKEN=...     # 自己生成：openssl rand -hex 32；早报的 .env 里填同一个
```

- 本机运行时由 Node 的 `--env-file-if-exists=.env` 读取（不需要 dotenv）；Docker 里由 `compose.yaml` 的 `env_file: .env` 传进容器，不写进镜像。
- 只从环境变量读取，不允许写进 `config.toml`，启动时缺少就报错并说明放哪里。
- 两者都注册进日志的脱敏列表；NIWA key 放在请求头 `x-apikey` 里，不放进 URL。
- 原来存在 GitHub Secrets 里的 key 读不出来，要去 NIWA 开发者门户重新复制一份（或新建一个 key）。阶段 1 删除 GitHub Actions 后，可以把仓库里的这些 Secrets 一并删掉。

`data/`（目录在仓库里，内容不提交，容器的数据卷）：

- `locations.json`：运行时加的地点（含到期日），以及所有地点的暂停状态；
- `settings.json`：运行时切换过的设置（只存改过的项，没有就用配置的值）；
- `timezones.json`：按坐标得到的时区（带当时的坐标）；
- `holidays/<国家>-<年>.json`：公假缓存（如 `NZ-2026.json`）；
- `weather/<地点 id>.json`：最近一次成功取到的原始逐小时天气，带取数时间、坐标和时区；
- `app.lock`：单实例锁；
- `tides/<地点 id>.json`：潮汐缓存，带取数日期、坐标、数据源和基准面；
- `snapshot.json`：最近一次计算结果，重启后直接可用。

所有写入都通过 `writeFileAtomic`。文件读出来损坏（不是合法 JSON 或校验不通过）时：

- `snapshot.json`、`timezones.json`、`tides/`、`weather/`、`holidays/` 是能重新获取的缓存：记一条警告，丢掉重新取；
- `locations.json`、`settings.json` 是用户的数据：**启动报错并说明是哪个文件**，不自动覆盖，等用户修好或删掉。

**网络和端口**：主机端口只绑定 `127.0.0.1:8787`，同一 Wi-Fi 下的其他设备访问不到。本机用 `curl` 调试；早报的容器用 `http://host.docker.internal:8787` 访问，和它连 Mac 上的 Ollama 一样（2026-12-02 用户选定，实测可以访问）。原来打算让两边加入同一个 Docker 网络 `kayak-net`，但早报的 compose 是所有用户共用一个模板，而 kayak 只是部分人的可选功能：写进模板会让所有人的容器都依赖 kayak 先启动，只写给个别人又要手工改 compose。以后搬到 Linux 服务器时（`host.docker.internal` 在那里访问不到只绑 `127.0.0.1` 的端口），和 Ollama 一起改成同一个网络，早报那边只改 `url`。

## 6. 实现阶段

### 第一批：服务本身（本仓库）

**阶段 1：重建项目骨架**（按 `new-project` skill）

- 删除旧代码、`yarn.lock`、`.nvmrc` 和三个 GitHub Actions；git 历史保留。
- 配好 pnpm（版本固定）、ESM、strict、eslint 模块边界规则（上面的模块顺序）、`#/` 引用、vitest、Dockerfile、`compose.yaml`、`data/` 和 `agent-context/`，写好 `AGENTS.md` 和只有 `@AGENTS.md` 的 `CLAUDE.md`。
- 验收：`pnpm test && pnpm lint && pnpm typecheck` 通过；故意写一个跨模块的深层引用，`pnpm lint` 能报出来；`docker compose up -d` 能启动，`docker compose stop` 能正常退出。

**阶段 2：配置、设置和地点**（`infra/`、`settings/`、`locations/`）

- zod 校验 `config.toml`，出错时用英文说明是哪一项；环境变量提供密钥。
- `start()` 从这里开始是 async：入口用 `start().catch(...)` 记日志并退出（不能只设 `exitCode`，否则已经建立的定时器会让进程挂着不退出）。`compose.yaml` 加上只读挂载 `config.toml` 和 `env_file: .env`。
- 预设地点和 `locations.json` 合并；id 重复时启动报错；阈值按“地点 > defaults”合并；暂停状态和到期日（按地点时区，到期日当天结束后停用）的判断是纯函数，传入 `now`。
- 设置按“`settings.json` > 配置”合并；判断某天是不是休息日是纯函数 `dayType(date, holidays, extraRestDays)`。
- 实现细节（阶段 2 开始时定下）：
  - 配置文件和数据目录的位置来自环境变量 `KAYAK_CONFIG`（默认 `config.toml`）和 `KAYAK_DATA_DIR`（默认 `data`），都相对工作目录；Docker 里工作目录是 `/app`，用默认值即可。
  - 每个模块定义自己那几节配置的 schema（`infra`：`[user]`、`[service]`；`settings`：`[rest_days]`、`[availability]`；`locations`：`[defaults]`、`[[locations]]`），`app` 把它们组合成整个文件的 schema，一次报告所有错误。
  - 代码和 JSON（`data/` 里的文件、接口）一律用 camelCase；TOML 用 snake_case。读 TOML 后把键名转成 camelCase 再用**同一个** schema 校验，报错时再把路径转回 snake_case（如 `locations[1].max_wind_kmh`）。这样地点的 schema 只有一份，配置文件、`locations.json` 和阶段 5b 的 `PUT` 接口共用。
  - 未知的键一律报错（防拼写错误）。`[service]`、`[defaults]` 的各项有默认值；`[user] home_timezone` 必须写（不猜用户的时区）。TOML 里的键必须是 snake_case：写成 camelCase 的键直接报错，否则它会被当成同名的 snake_case 键，两种都写时后写的悄悄覆盖前一个。不带引号的 TOML 日期（`extra_rest_days = [2026-12-24]`）和带引号的一样接受。
  - 取值范围：`port` 1–65535；`refresh_minutes` 5–1440；`forecast_days` 1–7（潮汐缓存 7 天）；`max_stale_hours` 1–48，且必须长于 `refresh_minutes`（否则每两次刷新之间都会变成过时）；`before_minutes` / `after_minutes` 0–360；`max_precip_pct` 0–100；`holiday_region` 默认 `NZ-AUK`（第 1 节）。
  - 时区必须是 IANA 数据库里的原样写法或 `UTC`：`pacific/auckland`、`+13:00`、`EST` 这类 Intl 也认的写法一律拒绝，前者以后会和 Open-Meteo 返回的名字对不上，后两者不管夏令时。
  - 地点名称（会出现在聊天消息里）不能为空白，不能含控制字符和不可见的格式字符（换行、行/段分隔符、双向文字覆盖、零宽字符）。
  - `KAYAK_API_TOKEN` 至少 32 个字符。启动时配置和密钥的问题一起报告，改一轮就够。
  - “时区未知时按 `home_timezone`”放在 `locations` 的 `locationState` 里，调用方只传 `home_timezone`，不各自写一遍。
  - 预期内的失败用 `{ ok: true, data } | { ok: false, reason }` 表示（和数据源同一个形状）；启动时遇到失败，`app` 记一条英文日志并退出。
  - `data/` 里的 JSON 文件带 `version` 字段，以后改格式时可以迁移。
  - `pnpm start` 启动后记一行每个地点的摘要（id、坐标、状态、生效的阈值来源），然后像阶段 1 一样待命：用户可以用它检查自己的 `config.toml`。
- 验收：校验、合并、id 冲突、原子写入、`extra_rest_days` 日期格式校验、`min_tide_m` 写在 `[defaults]` 时报错、设置合并、暂停、到期日（到期当天仍然有效、第二天停用；时区未知时按 `home_timezone`）都有单元测试。用户复制 `config.example.toml` 为 `config.toml`、核对四个地点的坐标和可用时间段后，`pnpm start` 和 `docker compose up` 都能打印出正确的地点摘要；故意写错一项能看到指明位置的报错。

**阶段 3：数据源**（`sources/`）

- 开头先用用户的 NIWA key 发一次真实请求，确认响应格式和额度，录成 fixture，结论写回第 2 节。
- `tides`：按天缓存，当天已有缓存就不请求；`weather`：逐小时风、阵风、降水概率和逐日日出日落；`holidays`：按年缓存，跨年时预报范围涉及的两个年份都要有（12 月底取下一年）。
- 都返回 `{ ok: true, data } | { ok: false, reason }`，超时 20 秒，错误信息脱敏。
- 实现细节（阶段 3 开始时定下）：
  - `sources/` 对外只有 `index.ts`；里面分 `http.ts`（带超时的 GET，返回 `Result`，`fetch` 由调用方传入，测试用假的）、`tides/`、`weather/`、`holidays/`、`timezones/`。
  - 内部时间一律是 UTC 毫秒时间戳（`number`），缓存文件里也是；只在输出时用 luxon 转成地点时区。
  - 高低潮：`{ time, heightM, type: 'high' | 'low' }`。天气按小时一行：`{ time, windKmh, windFromDeg, gustKmh, precipPct, weatherCode, visibilityM, airTempC }`，缺的值是 `null`（阶段 4 视为不达标）；按天一行：`{ date, sunrise, sunset }`，`date` 是按坐标得到的时区里的日期。
  - 潮汐缓存：`fetchedOn`（数据源所在时区的日期，NIWA 是新西兰）和当天相同、坐标、数据源、基准面都一致就直接用；否则请求 NIWA，成功就写缓存；失败时如果旧缓存坐标等一致、并且覆盖到 `forecast_days` 的最后一天，就用旧缓存（不算失败）。
  - 天气缓存：每次取成功就写，记下取了几天；`getWeather` 在缓存不到 `refresh_minutes`、坐标一致、天数够（`forecast_days` 调大后会重新取）时直接用缓存，否则请求。请求失败就返回失败，不拿旧缓存顶替（watcher 会保留上一次的时段并标 `stale`）。
  - 时区：天气取成功后，按坐标得到的时区写进 `data/timezones.json`。要不要警告由纯函数决定：地点写了 `timezone`、和按坐标得到的不一致，并且是第一次发现，或者两者之一变了，才警告一次。
  - 公假：每个国家每个年份一个文件 `data/holidays/<国家>-<年>.json`（如 `NZ-2026.json`），存这一年全国的所有公假（带 `counties`；Nager.Date 里不是 `Public` 类型的假日不要），用的时候再按 `holiday_region` 筛选，这样改地区不用重新取。超过 30 天的缓存会重新取一次（政府临时加的假日也能拿到），取不到时继续用旧的。需要的年份是 `home_timezone` 里从今天到 `forecast_days` 最后一天经过的年份。
  - 能重新获取的缓存（潮汐、天气、公假、时区）读出来损坏或读不了时记一条警告，当作没有缓存；写不进去（磁盘满、没有权限）时也只记警告，照常返回刚取到的数据。数据源从不抛错。
  - `pnpm fetch:dry [地点 id]`：不写地点 id 就是全部地点。按“天气 → 时区 → 潮汐 → 公假”的顺序取数，用地点时区打印日出日落、高低潮、逐小时天气和预报范围内的公假。会写缓存和 `timezones.json`，不拿锁，不写快照。
- 验收：用 fixture 测解析、缓存命中、缓存损坏时重新获取、坐标或数据源或基准面变了时潮汐缓存失效、天气缓存写入和读取（坐标变了时失效）、天气比 `forecast_days` 多取 1 天、坐标变了时重新获取时区、HTTP 错误和超时、Open-Meteo 的时间在两个 `TZ` 下解析结果相同、按坐标的时区（和配置的时区不一致时记警告）、潮汐数据源按坐标自动选择（新西兰坐标用 NIWA，海外坐标返回 not supported）和手动指定；`pnpm fetch:dry <地点 id>` 用真实接口打印解析结果；用户拿 NIWA 的潮时、潮高和 LINZ 潮汐表对一遍（四个地点都对，Greenhithe 尤其要看）。

**阶段 4：算时段**（`windows/`，纯函数）

- 找高潮：NIWA 直接返回高低潮点（阶段 3 的结论），取其中 `type: 'high'` 的点。
- 白天按每次高潮**当天**的日出日落判断（修复原代码里实际没有生效的“只要白天”过滤）。
- 每项条件是一个小的纯函数，组合起来判断一个窗口，方便以后加条件和返回原因。
- 展示模板也放在这里，是纯函数 `formatWindow(window)`：生成第二批提醒和早报共用的文字（见阶段 7 的示例）。kayak 不负责发消息，但模板是对时段的描述，放在一处，`windows:dry` 和早报都用同一份输出。接口带 `include=text` 时，每个时段多一个 `text` 字段放这段文字；天气代码的中文描述因此也挪到 kayak 这边（`windows/weather-codes.ts`，从早报的 `codes.ts` 复制过来，以后两边各自维护）。
- `pnpm windows:dry` 不启动服务，用真实数据直接打印每个地点的好时段（用上面的模板），用户这一阶段就能拿它和潮汐表、天气预报核对。
- 实现细节（阶段 4 开始时定下）：
  - 入口是纯函数 `computeWindows(input)`，输入一个地点（阈值、`min_tide_m`、风向扇区）、它的时区、高低潮、天气、公假（取不到时是 `undefined`）、设置、`now` 和 `forecast_days`。返回好时段，**也返回被排除的高潮和原因**（英文短句，如 `high tide after sunset (20:31)`、`10:00 wind 18 km/h > 15`）：`windows:dry` 打印出来方便核对，以后 watcher 的日志也能用。
  - 只看从地点时区的今天 0 点起 `forecast_days` 天内的高潮；已经结束的窗口不返回。
  - 时间一律是 UTC 毫秒；判断“哪一天”“几点”都用 luxon 在地点时区里算。可用时间段按墙上时间比较（窗口开始和结束换算成高潮那天 0 点起的墙上分钟数，跨到前一天或后一天时加减 1440），所以夏令时切换那天也按钟面时间判断。可用时间段是一天之内的，跨过午夜的窗口（只有 `after_minutes` 很大时才会出现）不算落在任何时间段里。
  - 覆盖到的整点按地点时区取整（`floor(start)` 到 `ceil(end)`），每一个整点都必须有天气数据。
  - 一小时内缺风速、风向、阵风、降水概率、天气代码中的任何一项都算不达标；能见度只有整个预报都没有时才跳过（`checks.visibility = "unavailable"`），否则缺了也算不达标；气温只在设了 `min_air_temp_c` 时才必须有。
  - 某天没有日出日落数据（极地或数据缺失）时，那天的高潮排除，原因是 `no sunrise/sunset data`。
  - 风向落在多个扇区里时取最低的上限；扇区 `from > to` 表示跨过 0°。
  - 八方位：每 45° 一个方位，以方位为中心（N 是 337.5°–22.5°），放在 `windows/compass.ts`，是唯一来源；`fetch:dry` 也改用它。
  - 模板 `formatWindow(window, { name, timezone, homeTimezone })`：风速、阵风、气温取整数；潮高一位小数；能见度 10 km 以上取整数 km，以下一位小数；风速和气温最小最大相同时只写一个数。风向用中文八方位，只有一个方向时写“西风”，有变化时写“西南转南”；天气代码按出现顺序去重后用“转”连接（`大致晴朗转局部多云`）。没有能见度或气温数据时省略那一项。公假写成“周一（Auckland Anniversary Day）”，只在窗口开始那天就是高潮那天时才加（星期按窗口开始时间写，公假按高潮那天算）；请假的日子和周末不加注。地点时区和 `home_timezone` 不同时，第一行时间后加“（当地时间）”。窗口跨过午夜时，结束时间前也写星期。
  - `windows:dry` 和 `fetch:dry` 共用取数的代码；`windows:dry` 先跳过暂停和过期的地点再取数（`fetch:dry` 是检查数据源用的，照样取）：天气缓存不到 `refresh_minutes` 就直接用（`fetch:dry` 总是重新取），潮汐和公假照常走缓存。打印每个好时段的 `text`，再列出被排除的高潮和原因。
- 验收：单元测试覆盖 `rest_days_only` 开和关、周末、公假（含奥克兰周年纪念日，其他地区的周年纪念日不算）、`extra_rest_days`、公假数据不可用时只按周末、公假用休息日的时间段、高潮在日出前或日落后（排除）、高潮刚好在日出或日落时刻（保留）、窗口跨过日出或日落（保留并标记）、窗口不完全在可用时间段里、窗口里某一小时不达标、缺天气数据的小时（视为不达标）、能见度不可用时跳过、雷暴、风向扇区（含跨 0° 的扇区）、最低潮高和气温（设和不设）、夏令时切换日（9 月和 4 月）、阈值按地点覆盖、整点覆盖范围（`floor(start)` 到 `ceil(end)`）、最后一天傍晚的窗口末尾落到第二天整点时仍能判断、时段 id 在起点相差一天的两次请求下相同、模板输出（含日出日落提示、公假名、风向变化、海外地点的“当地时间”）；两个 `TZ` 下都通过。用户用 `windows:dry` 核对过结果。

**阶段 5a：watcher 和快照**（`watcher/`、`app/`）

- 启动时加载快照并立即全量刷新；每分钟按墙上时钟检查是否该刷新；先取天气再取潮汐；失败重试一次；写快照；失败的地点标 `stale` / `error`；所有刷新和重算排队执行。
- SIGTERM 时等正在进行的刷新结束（最多 10 秒）后退出；等待期间再收到一次 SIGINT / SIGTERM 就立即退出（本机 Ctrl-C 两次）。
- 实现细节（阶段 5a 开始时定下）：
  - 取数的 `gather` 从 `app/` 挪到 `watcher/`，dry 命令和 watcher 共用；参数改成它用到的那几项（数据目录、NIWA key、`home_timezone`、`forecast_days`、`holiday_region`），不再要整个启动配置。
  - 快照 `data/snapshot.json`：`{ version: 1, holidays: "ok" | "unavailable", locations: [{ id, timezone, lastAttemptAt, lastSuccessAt, error, windows }] }`，时间是 UTC 毫秒。`windows` 的结构就是 `computeWindows` 输出的好时段，schema 写在 `windows/` 里，类型从 schema 推出（唯一来源）。只存好时段，不存被排除的原因（日志里有）。快照损坏时记警告、当作空的；读出来后去掉不在当前活动地点里的条目。
  - 刷新一个地点：天气和潮汐都成功就重算时段，`lastSuccessAt = now`、清掉 `error`；任一失败就保留原来的时段，`error` 记下原因（英文，已脱敏）。暂停、过期和不在地点列表里的地点不取数，也从快照里去掉。公假取不到不算失败：按只有周末算，快照顶层记 `holidays: "unavailable"`。
  - `ok` / `stale` / `error` 不写进快照，由纯函数 `locationStatus(entry, now, maxStaleHours)` 在读的时候算：从来没成功过、或距上次成功超过 `max_stale_hours` → `error`（时段清空）；否则最近一次出错 → `stale`；否则 `ok`。这样即使刷新本身卡住了，时间一过也会变成 `error`。
  - 定时：每分钟检查一次，距上一轮全量刷新开始已到 `refresh_minutes`（或时钟往回调了）就排一轮全量刷新；已有一轮在排队或进行中就不重复排。启动那一轮、重试和单个地点的刷新里，天气缓存不到 `refresh_minutes` 就直接用；之后的定时全量刷新总是重新取天气（否则一次重试留下的较新缓存会让下一轮跳过请求，数据最旧接近两倍 `refresh_minutes`）。天气缓存的取数时间比现在还晚（时钟往回调过）时算过期。
  - 重试：一轮里失败的地点记下“60 秒后重试”，在之后的每分钟检查里（实际 60–120 秒后）只刷新这些地点；天气缓存还新就不再请求，只补失败的那部分。重试也失败就等下一轮全量。
  - 排队：全量刷新、单个地点刷新和重新计算都进同一个队列依次执行。每个任务从当前内存里的快照算出新快照，结束后整体写盘；写不进去只记警告（快照能重新算出来）。
  - 重新计算（5b 切换设置、暂停地点时用）：用内存里每个地点最近一次成功取到的数据重算，不请求上游也不读磁盘。新增和恢复地点时对那个地点排一次刷新。
  - 锁 `data/app.lock`（通用文件操作，放在 `infra/`）：独占创建，写入 `{ pid, hostname, startedAt }`。已存在时，如果 hostname 相同、并且那个 pid 已经不在或者就是自己（容器重启后 pid 都是 1），说明是上次没删掉的锁，接管；否则启动失败：`another kayak instance is using this data directory (pid 123 on kayak since …); if none is running, delete data/app.lock`。容器和本机的 hostname 不同，判断不了对方是否还活着，所以不自动接管，由用户确认后删除。正常退出时删掉锁（只删自己的）。
  - 启动顺序：读配置 → 拿锁 → 读快照 → 打印地点摘要 → 排一轮全量刷新 → 开始每分钟检查。
  - 关闭：第一次 SIGTERM / SIGINT 停止每分钟检查，排队还没开始的任务丢掉，等正在执行的任务结束（最多 10 秒），删锁后退出（退出码 0）。等待期间再收到一次信号就删锁、立即退出（退出码 1）。
  - 日志：每轮开始和结束各一行；每个地点一行，如 `browns-bay: 6 high tides, 1 good window` 或 `browns-bay: failed (weather: ...); keeping 1 window from 2026-12-04T19:00Z; retrying in 60 s`。
  - 可测性：watcher 的取数函数、时钟和定时器都由参数传入，单元测试不碰网络和真实时间。“启动时天气缓存未过期不请求上游”用真实的取数代码测：先跑一轮写好缓存，再启动一次，这时 `fetch` 一被调用就报错。
- 验收：单元测试覆盖启动刷新（天气缓存未过期时不请求上游）、重新计算只读缓存、`app.lock` 被占用时启动失败并说明原因、dry 命令不写快照、时钟一下跳过 8 小时后下一次检查立即刷新、`stale` 到 `error` 的转变、快照里已删除的地点被过滤；并发测试：定时刷新和重算同时触发，快照不丢数据；`pnpm start` 跑起来，看日志里每个地点每轮一行。

**阶段 5b：HTTP 接口和部署**（`api/`、`app/`）

- 第 4 节的全部接口，鉴权用常量时间比较，输入限制按第 4 节；增删、暂停地点和切换设置都交给 watcher 排队。
- `compose.yaml`：创建并加入网络 `kayak-net`（见第 5 节；阶段 6 去掉了，改成 `host.docker.internal`），端口只绑定 `127.0.0.1`，healthcheck 调 `/health`。
- 实现细节（阶段 5b 开始时定下）：
  - **结构**：`api/` 里每组接口一个文件，处理函数是 `(请求) → { status, body }`，不碰 `node:http`；`server.ts` 只负责 HTTP（读请求体、鉴权、路由、写 JSON）。接口测试用真实的 store、watcher（取数函数是假的）和 HTTP 服务（随机端口），这样鉴权、路由和处理函数一起覆盖到。请求和响应的 zod schema 放在 `api/schemas.ts`，是唯一来源。
  - **监听地址**：环境变量 `KAYAK_HOST`，默认 `127.0.0.1`（本机 `pnpm start` 时同一 Wi-Fi 的设备访问不到）；`compose.yaml` 设成 `0.0.0.0`，再由端口映射 `127.0.0.1:8787:8787` 限制在本机。端口来自 `[service] port`；改了端口要同时改 `compose.yaml` 的映射。
  - **鉴权**：两边各取 SHA-256 再用 `timingSafeEqual` 比较（长度不同也不提前返回）。`Bearer` 不分大小写（HTTP 规定如此），token 区分。缺少或不对都是 401 `{ "error": "missing or invalid bearer token" }`。
  - **错误**：都是 `{ "error": "<英文说明>" }`。400 参数或请求体不合法（指出字段）；401；404 路径或地点不存在；405 方法不对（带 `Allow`）；409 和配置里的地点冲突；413 请求体超过 16 KB；503 服务正在关闭；500 只用于写 `data/` 失败这类本服务自己的问题。查询参数也是严格的：不认识的参数（比如把 `days` 写成 `day`）返回 400。
  - **`GET /v1/windows`**：`location` 是不存在的 id 时 404；存在但暂停或过期时返回空的 `locations`。`days` 必须是 1 到 `forecast_days` 的整数，按高潮时间落在地点时区的哪一天判断（和阶段 4 一致），再去掉已经结束（`end <= now`）的时段。刚加的地点还没刷新过时 `status: "error"`、`error: "not refreshed yet"`、`timezone` 可能是 `null`。`updatedAt` 是上次成功的时间（UTC），从来没成功过时是 `null`。
  - **`GET /health`**：`lastRefreshAt` 是所有地点里最近一次成功的时间。没有活动地点时 `ok: true`；否则距 `lastRefreshAt` 不超过 `max_stale_hours` 才 `ok: true`。`ok: false` 时状态码 503，Docker healthcheck 据此显示 unhealthy（`start_period` 留给启动那轮刷新）。镜像里没有 curl，healthcheck 用 `node -e` 发请求。
  - **`GET /v1/locations`**：每个地点 `id`、`name`、`latitude`、`longitude`、`timezone`（不知道时 `null`）、`timezoneSource`（`config` / `coordinates` / `null`）、`tideSource`（`niwa` / `null`，`null` 即这里还不支持潮汐）、`minTideM`、`avoidWindFrom`、`thresholds`、`source`、`state`、`expires`。
  - **写操作排队**：watcher 加一个 `run(job)`，在同一个队列里执行任意任务；任务里可以要求重算或忘掉某个地点（去掉它的内存数据和快照条目），都在同一步里完成。增删、暂停地点和切换设置的处理函数把“检查是否冲突 → 写 `data/locations.json` 或 `data/settings.json` → 更新内存里的列表 → 需要时重算 → 生成响应”整个作为一个任务，所以正在进行的刷新、别的请求都不会插在中间，响应里的设置和时段总是一致的。需要请求上游的刷新在这个任务之后另外排队。内存里的地点和设置由 `api/store.ts` 持有，watcher 每次任务开始时从它读。写文件失败时内存不变，返回 500。
  - **什么时候返回**：`PATCH /v1/settings` 和暂停等重算做完再返回（只用内存里的数据，很快），响应之后立刻 `GET` 就能看到新结果。`PUT` 新建、替换地点和恢复地点只等文件写好就返回，对这个地点的刷新在后台排队（可能要请求上游）；刷新完成前它在 `/v1/windows` 里是 `not refreshed yet`（新地点、换了地方的替换、恢复的地点：暂停时它的数据已经去掉）或上一次的结果（同一个地方的替换）。
  - **`PUT /v1/locations/<id>`**：请求体就是 `locations.json` 里一个地点的字段，camelCase，不带 `id`（以路径为准），不认识的字段返回 400。新建返回 201，替换返回 200，响应体是这个地点（格式同 `GET /v1/locations` 的一项）。替换保留原来的暂停状态。替换时坐标、`tideSource` 或 `timezone` 变了，就当作新地点：丢掉内存里的数据和快照条目，不拿原来那个地方的时段顶替；只改名字、阈值等时保留，等刷新完成后按新设置重算。
  - **`PATCH /v1/locations/<id>`**：`{ "paused": true | false }`，返回这个地点。状态没变时也返回 200，不排任务。
  - **`DELETE /v1/locations/<id>`**：返回 204。同时删掉这个地点的 `tides/`、`weather/` 缓存和 `timezones.json` 里的条目，再重算一次（快照条目随之去掉）。
  - **`GET` / `PATCH /v1/settings`**：都返回 `{ "restDaysOnly": true, "restDaysOnlySource": "config" | "runtime" }`。
  - **日志**：每个请求一行（方法、路径、状态码、耗时），不含查询参数以外的内容，不含请求头；`/health` 不记（Docker 每 30 秒调一次）。
  - **关闭**：第一次 SIGTERM / SIGINT 先停止接受新连接，再按阶段 5a 停 watcher；排队中被丢掉的写操作返回 503。
  - **启动顺序**：阶段 5a 的顺序，在开始刷新前先监听端口；端口被占用时删锁、报错退出（`port 8787 is already in use`），不开始取数。
  - **`docs/api.md`**：中文写每个接口的参数、响应和错误，带 JSON 示例；测试把文档里每个标了 schema 名的示例拿出来用对应的 zod schema 校验。
- 验收：接口测试（401、400、409、`days` 越界、`days` 按地点时区的日历天（含夏令时切换那天）、打开工作日后原来被过滤的工作日时段立即出现且没有请求上游、带和不带 `include=text`（不带时没有 `text` 字段，其余字段完全相同）、`include` 取非法值、请求体过大、`stale` 和 `error`、已结束的时段被过滤、切换 `restDaysOnly` 后结果立即变化且重启后保持、删除地点后快照和缓存一起清掉、暂停和恢复（含配置里的地点）、过期地点不出现在 `/v1/windows`、海外坐标的地点是 `error` 且不影响其他地点）；在 Docker 里跑起来，用 `curl` 调通全部接口，`docker compose ps` 显示 healthy，从加入 `kayak-net` 的另一个容器能访问 `http://kayak:8787`（阶段 6 改成从另一个容器经 `host.docker.internal` 访问）；先删掉 `kayak-net` 网络再 `docker compose up`，确认能自己创建。

第一批做完后，用户先单独用几天，确认时段判断靠谱，再开始第二批。

### 第二批：接入早报（`my-morning-brief` 仓库）

开始前把下面的内容细化成那边 PLAN.md 的新阶段，按那边的模块规则放位置，请用户审阅后再写代码。

**阶段 6：早报小节**

- `sources/kayak/`：调 `GET /v1/windows?include=text`（小节和提醒用 `text`，去重、`stale` 判断、提前量和聊天上下文用数据），用那边自己的 zod schema 校验响应（两个仓库不共享代码，接口靠 `/v1` 和 `docs/api.md` 约定）。
- 早报里加“🛶 划船”一节：**直接用接口返回的 `text`，原样附在模型生成的正文后面，不交给模型改写**（2026-11-29 用户决定）。模型只需要知道有这一节（例如提示词里说明“划船信息另附，不用复述”），聊天追问时把这些数据放进上下文。
- 没有好时段时这一节写“未来 N 天没有合适的时段”（N 取 kayak 的 `forecast_days`，不写死；2026-12-02 用户选定写这一行）；kayak 服务连不上时写“划船数据获取失败”；地点 `stale` 时注明“数据 X 小时未更新”，`error` 时写“数据获取失败”；其他部分照常。
- 配置 `[kayak] enabled`、`url`（容器里是 `http://host.docker.internal:8787`，见第 5 节“网络和端口”），token 放 `.env`。这是个人可选的功能，默认关闭。
- 细化后的内容在早报 PLAN.md 的阶段 10（2026-12-02）。和上面不同的地方：写早报的模型看不到划船数据，提示词不改；聊天上下文用和小节相同的文字，不是原始数据。
- **这个仓库要配合改的**：
  - `GET /v1/windows` 的响应顶层加 `days`（这次返回几天：请求的 `days`，不写时是 `forecast_days`），早报用它写“未来 N 天”。
  - `compose.yaml` 去掉 `kayak-net`；README 和 `docs/api.md` 改成早报用 `host.docker.internal:8787` 访问。
  - 验收：接口测试检查 `days`（不写和写了 `days` 两种）；`docs/api.md` 的例子通过 schema 测试；重建容器后 healthy，从另一个容器经 `host.docker.internal` 访问 `/health` 返回 200。

**阶段 7：主动提醒**

- `scheduler/` 里加一个轮询（默认每 30 分钟）：拿到没提醒过的时段 id 就私信用户。消息用接口返回的 `text`（模板在 kayak 的 `formatWindow`，见阶段 4），不经过模型，**列出完整的天气情况，让用户自己判断**，例如：

  ```
  🛶 周日 09:14–11:14 Browns Bay 适合划船
  高潮 10:14（3.1 m）
  风 7–9 km/h，西南转南，阵风最大 18 km/h
  大致晴朗转局部多云，降水概率最高 10%，17–19°C，能见度 24 km
  ```

  风向写出变化（“西南转南”），因为同样的风速，风向不同感受差别很大，而地点的风向扇区还没配置。

  窗口跨过日出或日落时，多一行醒目的提示（“⚠️ 日出 05:58，窗口前段天还没亮”或者“⚠️ 日落 20:31，窗口后段天已经黑了”），例如傍晚的时段：

  ```
  🛶 周三 19:30–21:30 Greenhithe Wharf 适合划船
  高潮 20:30（3.0 m）
  ⚠️ 日落 20:31，窗口后段天已经黑了
  风 5–8 km/h，西风，阵风最大 14 km/h
  晴，降水概率最高 0%，16–18°C，能见度 30 km
  ```

- **不刷屏**：同一次轮询发现的多个新时段合并成一条消息。
- **提前量**：只提醒开始时间在 3 小时之后、48 小时之内的时段（都可配置）。太近来不及去；太远预报不准，等进入 48 小时再提醒。
- **和早报不重复**：早报“划船”小节列出的时段 id 同样记为已提醒。
- **不用过时的数据提醒**：`stale` 和 `error` 的地点不发提醒。
- 已提醒的 id 存在 `data/kayak-alerts.json`，过期的自动清理。
- 只在白天发（例如 07:00–21:00，按当前生效时区），夜里出现的时段等到早上再发。
- `/kayak on|off|status` 开关提醒，状态存进 `data/`；配置里的 `alerts` 给出默认值。早报小节不受这个开关影响。
- `/kayak workdays on|off`：调 kayak 的 `PATCH /v1/settings` 切换是否包括工作日（状态存在 kayak 那边，早报不另存一份）；`/kayak status` 一并显示。公假的时段在消息里注明，例如“周一（Auckland Anniversary Day）”。
- 验收：去重、安静时段、开关、提前量、`stale` 不提醒、kayak 服务失败时不报错不刷屏，都有单元测试；用户在测试机器人里收到一条真实提醒。
- 细化后的内容在早报 PLAN.md 的阶段 11（2026-12-03）。和上面不同的地方：安静时段和提前量放在早报的 `[kayak]` 配置里（`alert_hours`、`alert_min_hours`、`alert_max_hours`），打开 kayak 后提醒默认开；早报列过的时段从早报的归档里读；公假、日出日落的提示本来就在 `text` 里，早报不另外处理。**这个仓库不用改。**

### 第三批：海外地点（真要去海外度假前再做）

**阶段 8：全球潮汐数据源**

- 先调研并实测：Open-Meteo Marine 的 `sea_level_height_msl`（免费、不要 key、模型数据，近岸和港湾里潮时可能有偏差）、WorldTides、Stormglass（基于潮汐站，更准，要注册，免费额度小或付费）。拿度假地点附近的官方潮汐表对比潮时误差，结论写回本文，请用户选。
- 按 `TideSource` 接口加一个实现，NIWA 覆盖范围以外的坐标自动用它。不同数据源的潮高基准面不同：`min_tide_m` 本来就只能按地点设置，海外地点设它时按那个数据源的基准面填，`docs/api.md` 和 `GET /v1/locations` 注明每个地点用的基准面。
- 早报里的 `/kayak` 命令加暂停、恢复和带到期日的添加（见第 8 节“在早报聊天里管理地点”）。
- 验收：一个海外坐标从添加到收到提醒完整走通；到期后自动停用。

## 7. 以后怎么扩展

- **多用户**：和早报一样一人一个容器，各自的 `config.toml`、`data/` 和 token；代码里不出现“单例用户”的假设。真需要一个实例服务多个人时，地点按用户分开，接口路径改成 `/v1/users/<id>/...`。
- **上云**：配置和密钥都来自文件和环境变量，数据只在 `data/`，不依赖本机时区（时间都按地点的时区算）。可以部署在任何能挂数据卷的地方；早报改一下 `url` 即可。
- **换数据源或支持新西兰以外的地点**：`sources/` 对外只暴露“取潮汐”（`TideSource`）“取天气”两个接口，加一个实现不改调用方；第三批就是这样加全球潮汐。
- **别的调用方**：接口是通用的，以后别的 agent 或网页也可以直接调。
- **通知方式**：现在是早报定时来问（轮询，阶段 7），这个服务不主动推送（2026-12-03 和用户确认）。服务不用认识聊天渠道，调用方离线时也不会丢消息，下次来问拿到的是完整快照。等一个服务要通知很多调用方、或者需要几分钟内知道变化时，先加 webhook（时段变化时 POST 给登记的地址，带签名）；不上 pub-sub，免得多维护一个中间件。

## 8. 以后可以做的（这三批都不做）

- 时段失效提醒：之前提醒过的时段因为预报变差不再合适时，补发一句“周六取消”。
- 各地点的风向扇区：用户按经验补进配置即可，不用改代码（2026-11-29 用户不确定，先默认不限）。
- 浪高和涌浪（Open-Meteo Marine API）：模型分辨率粗，港湾里可能不准，对朝向豪拉基湾的 Browns Bay 和面向外海的 Hahei Beach 也许有用，先拿真实数据和实际情况对比。水温、潮流同理。
- 水质：Auckland Council 的 Safeswim，大雨后 Browns Bay 等海滩常有污水溢流警告。没有找到官方公开 API，要先调研。
- MetService 海上大风警告：没有免费 API。
- 预报可信度：较远的时段在早报里注明“预报较远，出发前再看看”。
- 分级：“很好 / 还行”，接口返回不达标的原因，方便在聊天里问“周六为什么不行”。
- 在早报聊天里管理地点（`/kayak add`、`/kayak remove`、`/kayak pause`、`/kayak resume`，添加时可以带到期日），调用 `PUT` / `DELETE` / `PATCH` 接口（暂停、恢复和带到期日的添加在第三批先做）；同样可以在聊天里增删 `extra_rest_days`（请假的日子）。
- 结合日历：日程冲突的时段不提醒，或者提醒里注明。
- 手动刷新接口 `POST /v1/refresh`。
