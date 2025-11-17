# POE 交易监控 Worker 部署指南

## 项目概述

这是一个 Cloudflare Worker 项目，用于定时监控 POE (流放之路) 交易历史，并通过 Bark API 发送推送通知。

## 部署前准备

### 1. 环境变量配置

项目需要以下环境变量，需要在 Cloudflare Workers 后台配置：

| 变量名 | 描述 | 是否必需 | 示例值 |
|--------|------|----------|--------|
| `POE_COOKIE` | POE 国服的 Cookie，用于访问交易历史 API | 是 | `POESESSID=your_session_id` |
| `BARK_KEY` | Bark 推送服务的密钥 | 是 | `your_bark_key` |
| `BARK_URL` | Bark 推送服务的 URL | 是 | `https://api.day.app` |
| `MONITOR_WINDOW_HOURS` | 监控时间窗口（小时） | 否 | `1` |

### 2. 获取 POE_COOKIE

1. 登录 POE 国服官网 (poe.game.qq.com)
2. 打开浏览器开发者工具
3. 刷新页面，在 Network 标签中找到对 API 的请求
4. 复制请求头中的 Cookie 值，特别是 `POESESSID` 部分

### 3. 获取 Bark 推送配置

1. 下载并安装 Bark 应用
2. 在应用中获取推送密钥
3. 推荐使用官方 API: `https://api.day.app`

## 部署步骤

### 1. 安装依赖

```bash
npm install
```

### 2. 配置 Wrangler

项目已包含基本的 [`wrangler.jsonc`](wrangler.jsonc) 配置文件，但需要添加定时任务配置。

修改 [`wrangler.jsonc`](wrangler.jsonc) 文件，添加以下内容：

```json
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "poe-trade-watcher",
  "main": "src/index.js",
  "compatibility_date": "2025-11-17",
  "observability": {
    "enabled": true
  },
  "triggers": {
    "crons": ["0 */2 * * *"]
  }
}
```

这里设置为每2小时执行一次，您可以根据需要调整 cron 表达式。

### 3. 设置环境变量

有三种方式设置环境变量：

#### 方式一：本地配置文件（推荐）

1. 复制环境变量模板：
   ```bash
   cp .env.example .env.local
   ```

2. 编辑 `.env.local` 文件，填入实际值：
   ```bash
   # POE 国服的登录 Cookie
   POE_COOKIE=your_actual_poe_cookie
   
   # Bark 推送服务配置
   BARK_KEY=your_actual_bark_key
   BARK_URL=https://api.day.app
   
   # 监控时间窗口
   MONITOR_WINDOW_HOURS=1
   ```

3. 部署时会自动同步环境变量：
   ```bash
   wrangler deploy
   ```

#### 方式二：通过 Wrangler 命令行

```bash
# 设置敏感信息为 secrets
wrangler secret put POE_COOKIE
wrangler secret put BARK_KEY
wrangler secret put BARK_URL

# 设置非敏感变量
wrangler variable set MONITOR_WINDOW_HOURS=1
```

#### 方式三：通过 Cloudflare Dashboard

1. 登录 Cloudflare Dashboard
2. 进入 Workers & Pages
3. 选择您的 Worker
4. 点击 "Settings" -> "Variables"
5. 添加环境变量和密钥

**注意**：
- 敏感信息（如 POE_COOKIE、BARK_KEY）建议使用 secrets 方式存储
- 非敏感配置（如 MONITOR_WINDOW_HOURS）可以使用普通变量
- 本地配置文件方式最方便，部署时会自动同步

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

1. **定时监控**：按照设定的 cron 表达式定时执行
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