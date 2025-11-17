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

// POE 国服 S28 交易历史 API 地址
const POE_TRADE_HISTORY_URL = 'https://poe.game.qq.com/api/trade/history/S28%E8%B5%9B%E5%AD%A3';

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
    const { POE_COOKIE, BARK_KEY, BARK_URL, MONITOR_WINDOW_HOURS } = env;
    const monitorHours = parseFloat(MONITOR_WINDOW_HOURS) || 1;
    
    console.log(`--- 交易监控定时任务开始 (监控窗口: ${monitorHours} 小时) ---`);

    try {
        // 1. 请求 POE 交易历史
        const poeResponse = await fetch(POE_TRADE_HISTORY_URL, {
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
            const MAX_DISPLAY_TRADES = 10;
            let displayLines = [...tradeLines];
            let notificationBody;
            
            if (tradeLines.length > MAX_DISPLAY_TRADES) {
                // 只显示前10条，最后一条添加省略号表示还有更多
                displayLines = tradeLines.slice(0, MAX_DISPLAY_TRADES - 1);
                displayLines.push('...(还有更多交易)');
            }
            
            // 4. 构造并发送单一的 Bark 推送
            const totalCount = tradeLines.length;
            const notificationTitle = `poe交易提醒：您有${totalCount}件物品已卖出`;
            notificationBody = displayLines.join('\n');
            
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
    // env 参数包含了我们在 Cloudflare 后台设置的所有环境变量/Secrets
    scheduled(event, env, ctx) {
        ctx.waitUntil(handleScheduled(env));
    }
};
