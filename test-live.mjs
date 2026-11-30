// 真实 CLI 冒烟测试必须显式选择运行；默认 npm test 不会加载本文件。
process.env.DSH_ROUTER_LIVE_TEST = '1'
await import('./test.mjs')
