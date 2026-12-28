# Daily Cognition · 每日认知与六级精读

参考 Apple Liquid Glass 极简毛玻璃风格打造的个人每日认知与英语六级（CET-6）精读网站。

## 核心特性
- **四大垂直板块**：`V2G 方案`（全球车网互动与厂区微网）、`全球格局与中美金融`（中美经济与纳指定投视角）、`AI 动态`（一手研究）、`GitHub 精选`。
- **英文主视觉 + 弱化中文 + 点词即译**：英文大号加粗突出、中文小号浅灰防抢眼；点击任意英文单词即可弹出毛玻璃释义与 🔊 朗读。
- **严格权威免费信源**：只抓 NREL、IEA、美联储、CNBC/Reuters、IMF、arXiv、GitHub 官方源，彻底淘汰二手聚合站。
- **每日 06:50 自动更新**：由 GitHub Actions + DeepSeek API 自动抓取、按你的偏好画像筛选并发布。
- **GitHub 一键同步**：在网站点击 Star 自动同步到你的 GitHub Stars；点击「感兴趣 / 不感兴趣」同步到 `data/preferences.json`，第二天自动生效。

---

## 3 分钟上线步骤（完全免费）

### 第 1 步：上传代码到 GitHub
1. 在 GitHub 新建一个仓库（例如 `daily-cognition`，建议选 **Public** 以免费使用 GitHub Pages）。
2. 将本目录所有文件上传 / 推送到仓库的 `main` 分支：
   ```bash
   git init
   git add .
   git commit -m "feat: initial Daily Cognition site"
   git branch -M main
   git remote add origin https://github.com/<你的用户名>/daily-cognition.git
   git push -u origin main
   ```

### 第 2 步：配置 DeepSeek API Key（用于每天 06:50 自动生成）
1. 进入你的 GitHub 仓库 → **Settings → Secrets and variables → Actions → New repository secret**。
2. Name 填：`DEEPSEEK_API_KEY`
3. Secret 填：你的 DeepSeek API Key，点击保存。
4. （可选）进入仓库顶部的 **Actions → Daily Cognition Update → Run workflow**，可以立刻手动测试跑一次自动更新！

### 第 3 步：开启 GitHub Pages 获取专属网址
1. 进入仓库 **Settings → Pages**。
2. Build and deployment → Source 选择 **Deploy from a branch**，Branch 选择 **main / (root)**，点击 **Save**。
3. 等待约 30 秒，页面顶部会显示你的专属网址：`https://<你的用户名>.github.io/daily-cognition/`（手机和电脑都能直接打开）。

---

## 在网页中开启 GitHub Star & 偏好自动同步
1. 打开你的网站，点击右上角 **「GitHub 同步」**。
2. 去 GitHub 生成一个 Token：
   - **最简单（Classic Token）**：勾选 `public_repo` 即可同时支持「自动 Star 开源项目」和「同步你的偏好画像到本仓库」。
   - **最小权限（Fine-grained Token）**：勾选 `Account permissions → Starring (Read and write)` + 仅针对本仓库的 `Repository permissions → Contents (Read and write)`。
3. 粘贴 Token（部署在 GitHub Pages 上时仓库地址会自动识别），点击「验证并保存」即可。
