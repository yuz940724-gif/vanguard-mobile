# 先锋行动 · Vanguard Mobile

[手机或电脑打开游戏](https://yuz940724-gif.github.io/vanguard-mobile/)　·　[新手对局](https://yuz940724-gif.github.io/vanguard-mobile/?map=provinggrounds&ai=easy)

<img src="docs/media/play-mobile.png" width="185" alt="扫码打开手机网页版">

一款中文界面的单人即时战略游戏。你指挥红方，在浏览器里和蓝方电脑对战。可选前沿靶场、北境平原、双岸海峡三张地图，有简单、标准、困难三档和可选的动态迷雾。游戏在本机运行，首次打开需要联网加载本站资源，无需注册、安装或导入游戏文件。建议使用支持 WebGL 2 和 DecompressionStream 的新版 Safari 或 Chrome。

## 第一局怎么玩

1. 点「开始对战」，然后点「展开基地」。
2. 打开「生产」建发电站。等进度走完，点「放置发电站」。游戏会选好一个空位，也可以轻点地图调整，绿色位置可以确认建造。
3. 接着建矿石精炼厂，配发的矿车会自动往返矿区。再建步兵营和战车工厂，训练步枪兵、生产重型坦克。可连续点按排队，长按卡片撤销一项。
4. 在矿区附近布置炮塔。有足够电力时建雷达站，解锁小地图。集结后点「全军」→「进攻」，再点战场下方，部队沿途自动迎战。摧毁对方基地并清剿残余部队。

## 操作

| 动作 | 手机 | 电脑 |
| --- | --- | --- |
| 移动视角与缩放 | 单指拖动、双指捏合 | 方向键、滚轮 |
| 选择部队 | 点目标，或点「框选」后拖动 | 左键点选或拖动 |
| 移动与攻击 | 选中部队后轻点地面或敌军 | 选中部队后右键下令 |
| 返回基地、集结 | 点「基地」「全军」「编队」 | 同样可点屏幕按钮 |

支持 1×、2×、3× 速度切换。切到后台会暂停，刷新或关闭页面会丢失本局进度。

## 版本范围

基于 [Vanguard Engine](https://github.com/harshilmathur/openra2/tree/8ba59f0bcd48ba0c89892c0455eeca7da4408f4c) 的 Original 模式。网页使用上游独立创作的[美术、声音、规则和地图](docs/ASSETS.md)。双方共用一套兵种和科技树，以地面作战为主。游戏没有包含《红色警戒 2》原版的游戏资源、战役或完整阵营，不提供原版素材下载或导入入口。项目与 EA、Westwood 及 OpenRA 均无隶属关系。

## 本地构建

开发者需要 Node.js 20.19+ 或 22.12+ 和 libwebp 的命令行工具 cwebp。可用 Node.js 22.16 和 npm 10 安装依赖并生成网站。

```sh
npm ci
npm run build:mobile
npm run preview:mobile
```

打开终端给出的本机地址。构建产物在 `apps/client/dist`，支持部署到子目录。开发时可运行 `npm run dev --workspace @vanguard/client`。发布分支是 `gh-pages`，需同时附上 LICENSE、THIRD_PARTY_NOTICES.txt 和指向对应源代码版本的 SOURCE.txt。

```sh
npm run typecheck
npm run lint
npm test
npm run test:mobile
```

最后一项在构建之后执行，读取实际发布的战场资源包，在三张地图中分别让三档 AI 对战只展开基地的玩家，检查采矿、出兵和胜负判定。

## 来源和许可

Copyright (C) 2026 Harshil Mathur and the Vanguard Engine contributors.

移动版于 2026-12-18 在上游提交 `8ba59f0` 基础上修改。改动包含中文大厅和战场界面、触摸手势与编队、建造选址、手机渲染、暂停和倍速、开局视野、资源压缩及静态发布。具体文件见 [变更清单](MOBILE_CHANGES.md)。

代码按 [GNU GPL v3 或更新版本](LICENSE) 提供，不附带任何担保。上游原创资源的来源和授权范围见 [资源说明](docs/ASSETS.md)。另见[第三方许可](THIRD_PARTY_NOTICES.txt)与[上游项目说明和致谢](UPSTREAM.md)。
