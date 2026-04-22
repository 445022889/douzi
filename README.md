# 豆子 / 豆包账号客户端

一个基于 **Electron + Next.js** 的豆包多账号桌面管理工具。

## 当前版本

- `1.0.11`

## 主要功能

- 多账号导入与本地管理
- 账号状态刷新
- 最后同步时间展示
- 可用账号一键复制 Cookies
- 不可用账号删除
- 左侧账号列表滚动
- 顶部标签安全滚动
- 屏蔽 `bitbrowser://` 等外部协议弹窗
- 本地 SQLite 存储

## 界面规则

- 账号列表显示 `手机号`
- 手机号统一脱敏为 `xxx****xx`
- 可用账号显示 `复制 Cookies`
- 不可用账号显示 `删除账号`

## 本地开发

```bash
npm install
npm run desktop:dev
```

## 打包 Windows 安装包

```bash
npm run dist:win
```

安装包输出目录：

- `D:\豆包管理软件\dist`

## 主要目录

- `D:\豆包管理软件\electron` Electron 外壳
- `D:\豆包管理软件\app` Next.js 页面与 API
- `D:\豆包管理软件\lib` 业务逻辑与 SQLite
- `D:\豆包管理软件\scripts` 打包辅助脚本

## 说明

- 本项目默认使用本地 SQLite 保存账号数据
- 打包时会生成精简后的 standalone 运行资源
