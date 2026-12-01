# data/

程序运行时产生的所有数据都在这里（Docker 里挂载为 `/app/data`）。除了这个 README，目录里的内容都不提交 git。

阶段 2 起读取 `locations.json` 和 `settings.json`（不存在时当作空）；阶段 3 起 `pnpm fetch:dry` 会写潮汐、天气、公假缓存和 `timezones.json`；阶段 5a 起 `pnpm start` 会写 `snapshot.json` 和 `app.lock`。全部文件（见 PLAN.md 第 5 节）：

| 文件                        | 内容                                           | 损坏时               |
| --------------------------- | ---------------------------------------------- | -------------------- |
| `locations.json`            | 运行时加的地点（含到期日），所有地点的暂停状态 | 启动报错，等用户修好 |
| `settings.json`             | 运行时切换过的设置                             | 启动报错，等用户修好 |
| `timezones.json`            | 按坐标得到的时区                               | 丢掉重新获取         |
| `tides/<地点 id>.json`      | 潮汐缓存                                       | 丢掉重新获取         |
| `weather/<地点 id>.json`    | 原始逐小时天气                                 | 丢掉重新获取         |
| `holidays/<国家>-<年>.json` | 公假缓存，如 `NZ-2026.json`                    | 丢掉重新获取         |
| `snapshot.json`             | 最近一次计算结果                               | 丢掉重新计算         |
| `app.lock`                  | 单实例锁                                       |                      |
