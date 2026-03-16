/**
 * Welcome to Cloudflare Workers! This is your first worker.
 *
 * - Run `npm run dev` in your terminal to start a development server
 * - Open a browser tab at http://localhost:8787/ to see your worker in action
 * - Run `npm run deploy` to publish your worker
 *
 * Learn more at https://developers.cloudflare.com/workers/
 */


// 注意：Cloudflare Worker 会自动将环境变量注入到同名常量中

/**
 * 环境变量配置说明
 * 以下环境变量需要在 Cloudflare Workers 后台配置：
 *
 * 必需的环境变量：
 * - POE_COOKIE: POE 国服的登录 Cookie，用于访问交易历史 API
 * - POE_TRADE_HISTORY_URL: POE 交易历史 API 地址，需要根据赛季调整
 * - BARK_KEY: Bark 推送服务的密钥
 * - BARK_URL: Bark 推送服务的 URL (通常为 https://api.day.app)
 *
 * 可选的环境变量：
 * - MONITOR_WINDOW_HOURS: 监控时间窗口（小时），默认为 4 小时
 */

// POE 交易历史 API 地址的默认值，需要根据赛季调整
const DEFAULT_POE_TRADE_HISTORY_URL = 'https://poe.game.qq.com/api/trade/history/S29%E8%B5%9B%E5%AD%A3';

// 配置常量
const MAX_DISPLAY_TRADES = 10; // 最大显示交易数量
const DEFAULT_MONITOR_HOURS = 4; // 默认监控时间窗口（小时）

/**
 * 核心逻辑函数：将 UTC 时间字符串转换为 JavaScript Date 对象
 */
function parseUTC(utcString) {
    return new Date(utcString);
}

/**
 * 翻译货币名称
 */
function translateCurrency(currency) {
    switch (currency) {
        case 'chaos':
            return '混沌石';
        case 'exalted':
            return '崇高石';
        case 'divine':
            return '神圣石';
        default:
            return currency;
    }
}

/**
 * 检查交易历史中是否有指定时间窗口内的交易，并返回格式化的推送内容行。
 */
function processTradeHistory(result, monitorWindowHours) {
    const WINDOW_MS = monitorWindowHours * 60 * 60 * 1000;
    const now = Date.now();
    const windowAgo = now - WINDOW_MS;
    const tradeLines = [];

    for (const trade of result) {
        const tradeTime = parseUTC(trade.time).getTime();

        if (tradeTime > windowAgo) {
            const item = trade.item || {};
            const price = trade.price || {};

            const itemName = item.name || '';
            const itemType = item.typeLine || '';
            let displayName = `${itemName} ${itemType}`.trim();

            const priceAmount = price.amount || '??';
            const priceCurrency = translateCurrency(price.currency || '???');

            const priceDisplay = `${priceAmount}x ${priceCurrency}`;

            const tradeLine = `${displayName} : ${priceDisplay}`;
            tradeLines.push(tradeLine);
        } else {
            break;
        }
    }
    return tradeLines;
}

/**
 * 通过 Bark API 发送推送通知 (已移除 URL 参数)
 */
async function sendBarkNotification(barkUrl, barkKey, title, content) {
    const encodedTitle = encodeURIComponent(title);
    const encodedContent = encodeURIComponent(content);

    // 移除 URL 参数，只保留 sound 和 group
    const url = `${barkUrl}/${barkKey}/${encodedTitle}/${encodedContent}?group=poe-trade&sound=bell`;

    try {
        const response = await fetch(url);
        if (!response.ok) {
            console.error(`Bark 推送失败，状态码: ${response.status}`);
        }
    } catch (error) {
        console.error('发送 Bark 通知时发生错误:', error);
    }
}

/**
 * 主执行函数 - Cloudflare Worker 定时任务入口
 */
async function handleScheduled(env) {
    // 从环境变量中获取配置
    const {
        POE_COOKIE,
        POE_TRADE_HISTORY_URL,
        BARK_KEY,
        BARK_URL,
        MONITOR_WINDOW_HOURS
    } = env;

    // 设置交易历史 API 地址，支持环境变量覆盖
    const tradeHistoryUrl = POE_TRADE_HISTORY_URL || DEFAULT_POE_TRADE_HISTORY_URL;

    // 设置监控时间窗口，默认为 1 小时
    const monitorHours = parseFloat(MONITOR_WINDOW_HOURS) || DEFAULT_MONITOR_HOURS;

    console.log(`--- 交易监控定时任务开始 (监控窗口: ${monitorHours} 小时) ---`);

    try {
        // 1. 请求 POE 交易历史
        const poeResponse = await fetch(tradeHistoryUrl, {
            headers: {
                'Cookie': POE_COOKIE,
                'User-Agent': 'Cloudflare Worker (POE Trade Watcher)',
                'Accept': 'application/json',
            },
        });

        if (!poeResponse.ok) {
            const errorText = await poeResponse.text();
            throw new Error(`请求POE API失败，状态码: ${poeResponse.status}. 响应: ${errorText}`);
        }

        const data = await poeResponse.json();

        if (!data || !data.result || !Array.isArray(data.result)) {
            throw new Error('POE API响应数据结构异常，缺少 result 字段。');
        }

        const tradeHistory = data.result;

        // 2. 解析和过滤新交易
        const tradeLines = processTradeHistory(tradeHistory, monitorHours);

        if (tradeLines.length > 0) {
            console.log(`发现 ${tradeLines.length} 条新交易。`);

            // 3. 处理交易显示数量限制
            let displayLines = [...tradeLines];

            if (tradeLines.length > MAX_DISPLAY_TRADES) {
                // 只显示前10条，最后一条添加省略号表示还有更多
                displayLines = tradeLines.slice(0, MAX_DISPLAY_TRADES - 1);
                displayLines.push('...(还有更多交易)');
            }

            // 4. 构造并发送单一的 Bark 推送
            const totalCount = tradeLines.length;
            const notificationTitle = `poe交易提醒：您有${totalCount}件物品已卖出`;
            const notificationBody = displayLines.join('\n');

            await sendBarkNotification(BARK_URL, BARK_KEY, notificationTitle, notificationBody);

        } else {
            console.log(`过去 ${monitorHours} 小时内没有发现新交易。`);
        }

    } catch (error) {
        console.error('交易监控执行失败:', error.message);
        // 如果主程序失败，也发送一个失败提醒
        await sendBarkNotification(BARK_URL, BARK_KEY, "POE监控错误", `Worker执行失败: ${error.message}`);
    }

    console.log('--- 交易监控定时任务结束 ---');
}

// 监听定时触发事件 (Cron Trigger)
export default {
    // HTTP 请求处理器 - 用于开发和调试
    async fetch(request, env, ctx) {
        // 只允许 GET 请求
        if (request.method !== 'GET') {
            return new Response('Method Not Allowed', { status: 405 });
        }

        try {
            // 手动触发交易监控（用于测试）
            ctx.waitUntil(handleScheduled(env));

            return new Response(JSON.stringify({
                message: 'POE 交易监控任务已触发',
                timestamp: new Date().toISOString(),
                note: '请查看控制台日志获取详细信息'
            }), {
                headers: { 'Content-Type': 'application/json' }
            });
        } catch (error) {
            return new Response(JSON.stringify({
                error: '执行失败',
                message: error.message
            }), {
                status: 500,
                headers: { 'Content-Type': 'application/json' }
            });
        }
    },

    // env 参数包含了我们在 Cloudflare 后台设置的所有环境变量/Secrets
    scheduled(event, env, ctx) {
        ctx.waitUntil(handleScheduled(env));
    }
};
