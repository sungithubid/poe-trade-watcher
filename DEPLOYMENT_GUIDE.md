# POE 交易监控 Worker 部署指南

## 项目概述

这是一个 Cloudflare Worker 项目，用于定时监控 POE (流放之路) 交易历史，并通过 Bark API 发送推送通知。

## 部署前准备

### 1. 环境变量配置

项目需要以下环境变量，需要在 Cloudflare Workers 后台配置：

| 变量名 | 描述 | 是否必需 | 默认值 | 配置方式 |
|--------|------|----------|--------|----------|
| `POE_COOKIE` | POE 国服的 Cookie，用于访问交易历史 API | 是 | 无 | Secret |
| `BARK_KEY` | Bark 推送服务的密钥 | 是 | 无 | Secret |
| `BARK_URL` | Bark 推送服务的 URL | 否 | `https://api.day.app` | wrangler.jsonc |
| `MONITOR_WINDOW_HOURS` | 监控时间窗口（小时） | 否 | `4` | wrangler.jsonc |

**注意**：
- `POE_COOKIE` 和 `BARK_KEY` 是敏感信息，必须通过 Secret 方式配置
- `BARK_URL` 和 `MONITOR_WINDOW_HOURS` 已在 [`wrangler.jsonc`](wrangler.jsonc) 中设置默认值，如需覆盖可通过 Variable 方式配置

### 2. 获取 POE_COOKIE

1. 登录 POE 国服官网 (poe.game.qq.com)
2. 打开浏览器开发者工具
3. 刷新页面，在 Network 标签中找到对 API 的请求
4. 复制请求头中的 Cookie 值，特别是 `POESESSID` 部分

### 3. 获取 Bark 推送配置

1. 下载并安装 Bark 应用
2. 在应用中获取推送密钥
3. 推荐使用官方 API: `https://api.day.app`

### 4. 本地开发环境配置（可选）

如果您需要在本地进行开发测试，可以创建 .env 文件：

1. 复制环境变量模板：
   ```bash
   cp .env.example .env
   ```

2. 编辑 `.env` 文件，填入实际值：
   ```bash
   # POE 国服的登录 Cookie
   POE_COOKIE=your_actual_poe_cookie
   
   # Bark 推送服务配置
   BARK_KEY=your_actual_bark_key
   BARK_URL=https://api.day.app
   
   # 监控时间窗口
   MONITOR_WINDOW_HOURS=4
   ```

**注意**：此 .env 文件仅用于本地开发测试，不会自动同步到 Cloudflare。部署时仍需通过 Wrangler 命令行或 Dashboard 配置环境变量。

## 部署步骤

### 1. 安装依赖

```bash
npm install
```

### 2. 配置 Wrangler

项目使用 [`wrangler.jsonc`](wrangler.jsonc) 配置文件，已包含以下设置：
- 定时任务：每4小时执行一次（cron 表达式：`0 */4 * * *`）
- 非敏感环境变量：`MONITOR_WINDOW_HOURS` 和 `BARK_URL`

定时任务使用 JSON 格式的 `triggers.crons` 配置，确保与 Wrangler v4.x 兼容。

**注意**：wrangler.jsonc 不会自动加载 .env 文件并在部署时同步到 Cloudflare。所有环境变量需要通过以下方式之一手动配置。

### 3. 设置环境变量

有两种方式设置环境变量：

#### 方式一：通过 Wrangler 命令行（推荐）

1. 设置敏感信息为 secrets：
   ```bash
   # POE 国服的登录 Cookie
   wrangler secret put POE_COOKIE
   
   # Bark 推送服务的密钥
   wrangler secret put BARK_KEY
   ```

2. 设置非敏感变量（可选，wrangler.jsonc 中已定义默认值）：
   ```bash
   # 监控时间窗口（覆盖 wrangler.jsonc 中的默认值）
   wrangler variable set MONITOR_WINDOW_HOURS=4
   
   # Bark 推送服务 URL（覆盖 wrangler.jsonc 中的默认值）
   wrangler variable set BARK_URL=https://api.day.app
   ```

#### 方式二：通过 Cloudflare Dashboard

1. 登录 Cloudflare Dashboard
2. 进入 Workers & Pages
3. 选择您的 Worker
4. 点击 "Settings" -> "Variables"
5. 添加环境变量和密钥：
   - 添加 **Secret**：`POE_COOKIE` 和 `BARK_KEY`
   - 添加 **Variable**：`MONITOR_WINDOW_HOURS` 和 `BARK_URL`（如需覆盖默认值）

**注意**：
- 敏感信息（如 POE_COOKIE、BARK_KEY）必须使用 secrets 方式存储
- 非敏感配置（如 MONITOR_WINDOW_HOURS、BARK_URL）已在 [`wrangler.jsonc`](wrangler.jsonc) 中设置默认值
- 本地 .env 文件仅用于开发测试，不会自动同步到 Cloudflare

### 4. 部署到 Cloudflare

```bash
npm run deploy
```

或者：

```bash
wrangler deploy
```

### 5. 验证部署

1. 在 Cloudflare Dashboard 中查看 Worker 是否部署成功
2. 检查定时任务是否正确设置
3. 可以手动触发测试：

```bash
wrangler dev
```

## 功能说明

### 主要功能

1. **定时监控**：每4小时按照设定的 cron 表达式定时执行
2. **交易历史获取**：从 POE 国服 API 获取最近的交易历史
3. **数据过滤**：只返回指定时间窗口内的交易记录
4. **推送通知**：通过 Bark API 发送格式化的推送通知

### 工作流程

1. Worker 按照设定的时间间隔被触发
2. 请求 POE 交易历史 API，携带用户 Cookie
3. 解析返回的 JSON 数据，过滤出时间窗口内的交易
4. 格式化交易信息为易读的文本
5. 通过 Bark API 发送推送通知

### 错误处理

- 如果 POE API 请求失败，会记录错误并发送错误通知
- 如果 Bark 推送失败，会在控制台记录错误
- 所有操作都有适当的错误捕获和日志记录

## 注意事项

1. **Cookie 有效期**：POE 的 Cookie 可能会过期，需要定期更新
2. **API 限制**：注意 POE API 的请求频率限制
3. **推送内容长度**：Bark API 对推送内容长度有限制，大量交易可能被截断
4. **时区处理**：代码中使用 UTC 时间，请注意时区转换

## 故障排除

### 常见问题

1. **部署失败**
   - 检查 `wrangler.jsonc` 语法是否正确
   - 确认已登录 Cloudflare 账户：`wrangler auth login`

2. **定时任务不执行**
   - 确认 cron 表达式格式正确
   - 检查 Worker 是否正确部署

3. **获取不到交易数据**
   - 检查 POE_COOKIE 是否有效
   - 确认 API URL 是否正确

4. **推送不成功**
   - 验证 BARK_KEY 和 BARK_URL 是否正确
   - 检查推送内容是否过长

### 调试方法

1. 本地开发：`npm run dev`
2. 查看日志：在 Cloudflare Dashboard 中查看 Worker 日志
3. 手动测试：可以临时修改代码添加 HTTP 触发器进行测试

## 更新与维护

1. 定期检查 POE Cookie 是否有效
2. 根据需要调整监控频率
3. 监控 Worker 执行日志，确保正常运行
4. 根据 POE API 变化更新代码

## 扩展功能建议

1. 添加多种推送方式支持（如邮件、钉钉等）
2. 实现交易数据本地存储
3. 添加交易统计分析功能
4. 支持多个 POE 账户监控