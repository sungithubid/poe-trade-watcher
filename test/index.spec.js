import { env, createExecutionContext, waitOnExecutionContext, SELF } from 'cloudflare:test';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import worker from '../src';

// 模拟环境变量
const mockEnv = {
	POE_COOKIE: 'test_poe_cookie',
	BARK_KEY: 'test_bark_key',
	BARK_URL: 'https://api.day.app',
	MONITOR_WINDOW_HOURS: '1'
};

// 模拟 POE API 响应数据
const mockPoeResponse = {
	result: [
		{
			time: '2025-11-17T05:00:00.000Z',
			item: {
				name: '测试物品',
				typeLine: '传奇物品'
			},
			price: {
				amount: 10,
				currency: 'chaos'
			}
		},
		{
			time: '2025-11-17T04:00:00.000Z',
			item: {
				name: '',
				typeLine: '普通物品'
			},
			price: {
				amount: 1,
				currency: 'exalted'
			}
		}
	]
};

// 模拟大量交易数据（测试限制功能）
const mockLargePoeResponse = {
	result: Array.from({ length: 15 }, (_, i) => ({
		time: `2025-11-17T${5 - i}:00:00.000Z`,
		item: {
			name: `测试物品${i + 1}`,
			typeLine: '传奇物品'
		},
		price: {
			amount: i + 1,
			currency: 'chaos'
		}
	}))
};

describe('POE 交易监控 Worker', () => {
	beforeEach(() => {
		// 清除所有模拟调用记录
		vi.clearAllMocks();
	});

	describe('HTTP 请求处理', () => {
		it('应该响应 GET 请求并触发监控任务', async () => {
			global.fetch = vi.fn()
				.mockResolvedValueOnce({
					ok: true,
					json: async () => mockPoeResponse
				})
				.mockResolvedValueOnce({
					ok: true
				});

			const request = new Request('http://localhost:8787/', { method: 'GET' });
			const ctx = createExecutionContext();
			
			const response = await worker.fetch(request, mockEnv, ctx);
			await waitOnExecutionContext(ctx);

			expect(response.status).toBe(200);
			const responseData = await response.json();
			expect(responseData.message).toContain('POE 交易监控任务已触发');
			
			// 验证监控任务被触发
			expect(fetch).toHaveBeenCalledTimes(2);
		});

		it('应该拒绝非 GET 请求', async () => {
			const request = new Request('http://localhost:8787/', { method: 'POST' });
			const ctx = createExecutionContext();
			
			const response = await worker.fetch(request, mockEnv, ctx);
			
			expect(response.status).toBe(405);
			expect(await response.text()).toBe('Method Not Allowed');
		});
	});

	describe('定时任务处理', () => {
		it('应该正确处理交易历史并发送推送', async () => {
			// 模拟 fetch API
			global.fetch = vi.fn()
				// 第一次调用：POE API
				.mockResolvedValueOnce({
					ok: true,
					json: async () => mockPoeResponse
				})
				// 第二次调用：Bark API
				.mockResolvedValueOnce({
					ok: true
				});

			const ctx = createExecutionContext();
			
			// 调用定时任务处理器
			await worker.scheduled({}, mockEnv, ctx);
			await waitOnExecutionContext(ctx);

			// 验证 fetch 调用
			expect(fetch).toHaveBeenCalledTimes(2);
			
			// 验证 POE API 调用
			const [poeCall] = fetch.mock.calls[0];
			expect(poeCall).toBe('https://poe.game.qq.com/api/trade/history/S28%E8%B5%9B%E5%AD%A3');
			
			// 验证 Bark API 调用
			const [barkUrl] = fetch.mock.calls[1];
			expect(barkUrl).toContain('https://api.day.app/test_bark_key/');
			expect(barkUrl).toContain('poe%E4%BA%A4%E6%98%93%E6%8F%90%E9%86%92%EF%BC%9A%E6%82%A8%E6%9C%892%E4%BB%B6%E7%89%A9%E5%93%81%E5%B7%B2%E5%8D%96%E5%87%BA');
		});

		it('应该正确处理超过10条交易的情况', async () => {
			// 模拟 fetch API
			global.fetch = vi.fn()
				.mockResolvedValueOnce({
					ok: true,
					json: async () => mockLargePoeResponse
				})
				.mockResolvedValueOnce({
					ok: true
				});

			const ctx = createExecutionContext();
			
			// 调用定时任务处理器
			await worker.scheduled({}, mockEnv, ctx);
			await waitOnExecutionContext(ctx);

			// 验证 Bark API 调用
			const [barkUrl] = fetch.mock.calls[1];
			expect(barkUrl).toContain('poe%E4%BA%A4%E6%98%93%E6%8F%90%E9%86%92%EF%BC%9A%E6%82%A8%E6%9C%8915%E4%BB%B6%E7%89%A9%E5%93%81%E5%B7%B2%E5%8D%96%E5%87%BA');
			
			// 验证推送内容包含省略号
			const barkContent = decodeURIComponent(barkUrl.split('/')[5]);
			expect(barkContent).toContain('...(还有更多交易)');
		});

		it('应该在没有新交易时不发送推送', async () => {
			// 模拟空交易响应
			const emptyResponse = { result: [] };
			
			global.fetch = vi.fn()
				.mockResolvedValueOnce({
					ok: true,
					json: async () => emptyResponse
				});

			const ctx = createExecutionContext();
			
			// 调用定时任务处理器
			await worker.scheduled({}, mockEnv, ctx);
			await waitOnExecutionContext(ctx);

			// 验证只调用了 POE API，没有调用 Bark API
			expect(fetch).toHaveBeenCalledTimes(1);
			expect(fetch.mock.calls[0][0]).toBe('https://poe.game.qq.com/api/trade/history/S28%E8%B5%9B%E5%AD%A3');
		});

		it('应该正确处理 API 错误', async () => {
			// 模拟 POE API 错误
			global.fetch = vi.fn()
				.mockResolvedValueOnce({
					ok: false,
					status: 500,
					text: async () => 'Internal Server Error'
				})
				// 错误情况下仍应发送错误通知
				.mockResolvedValueOnce({
					ok: true
				});

			const ctx = createExecutionContext();
			
			// 调用定时任务处理器
			await worker.scheduled({}, mockEnv, ctx);
			await waitOnExecutionContext(ctx);

			// 验证调用了两次 fetch（POE API + 错误通知）
			expect(fetch).toHaveBeenCalledTimes(2);
			
			// 验证错误通知
			const [barkUrl] = fetch.mock.calls[1];
			expect(barkUrl).toContain('POE%E7%9B%91%E6%8E%A7%E9%94%99%E8%AF%AF');
		});
	});

	describe('辅助函数测试', () => {
		it('应该正确翻译货币名称', async () => {
			// 创建一个包含不同货币的测试响应
			const testResponse = {
				result: [
					{
						time: '2025-11-17T05:00:00.000Z',
						item: { name: '测试', typeLine: '物品' },
						price: { amount: 1, currency: 'chaos' }
					},
					{
						time: '2025-11-17T04:00:00.000Z',
						item: { name: '测试2', typeLine: '物品2' },
						price: { amount: 1, currency: 'exalted' }
					},
					{
						time: '2025-11-17T03:00:00.000Z',
						item: { name: '测试3', typeLine: '物品3' },
						price: { amount: 1, currency: 'divine' }
					},
					{
						time: '2025-11-17T02:00:00.000Z',
						item: { name: '测试4', typeLine: '物品4' },
						price: { amount: 1, currency: 'unknown' }
					}
				]
			};

			global.fetch = vi.fn()
				.mockResolvedValueOnce({
					ok: true,
					json: async () => testResponse
				})
				.mockResolvedValueOnce({
					ok: true
				});

			const ctx = createExecutionContext();
			await worker.scheduled({}, mockEnv, ctx);
			await waitOnExecutionContext(ctx);

			// 验证推送内容包含正确的货币翻译
			const [barkUrl] = fetch.mock.calls[1];
			const barkContent = decodeURIComponent(barkUrl.split('/')[5]);
			
			expect(barkContent).toContain('混沌石');
			expect(barkContent).toContain('崇高石');
			expect(barkContent).toContain('神圣石');
			expect(barkContent).toContain('unknown'); // 未知货币应保持原样
		});
	});

	describe('环境变量处理', () => {
		it('应该使用默认监控时间窗口', async () => {
			const envWithoutHours = {
				...mockEnv,
				MONITOR_WINDOW_HOURS: undefined
			};

			global.fetch = vi.fn()
				.mockResolvedValueOnce({
					ok: true,
					json: async () => ({ result: [] })
				});

			const ctx = createExecutionContext();
			await worker.scheduled({}, envWithoutHours, ctx);
			await waitOnExecutionContext(ctx);

			// 验证即使没有设置 MONITOR_WINDOW_HOURS 也能正常运行
			expect(fetch).toHaveBeenCalledTimes(1);
		});
	});
});
