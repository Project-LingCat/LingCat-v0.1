<div align="center">
  <h1>灵猫</h1>
</div>
<br>

一个普通的即时通讯项目——简单, 轻量, 纯粹, 时而天真

## 简介

本项目是由 **月有阴晴圆缺** 使用 Node.js + React 编写的轻量级自部署的即时通讯应用

- **前端**: MDUI v2（Material Design 3 风格 UI 库, 已魔改）
- **后端**: Express + WebSocket + Knex (SQLite)
- **加密**: X25519 密钥交换 + XChaCha20-Poly1305 会话加密

> 在本项目之前, 本人也有多次即时通讯类应用程序的开发尝试, 但多以失败告终. 
>
> 本项目在多处 vibe 以快速开发功能, 但也不乏自己的审查和测试, 以及个人风格的修改. 
>
> 如果发现任何 Bug, 欢迎各位提交修复 ^_^

## 基础功能部署

```bash
git clone https://codeberg.org/CrescentLeaf/LingCat
cd LingCat

# 安装依赖
npm install -d

# 首次启动服务端, 生成密钥
npm run server
# 生成密钥后按 Ctrl+C 关闭

# 构建前端
npm run build-client

# 再次启动服务端
npm run server
```

启动后访问 `http://localhost:3601` 即可看到页面. 

> 所有数据（数据库、密钥、上传文件）存放在 `./lingcat_data/`

### 实验性消息存储

默认仍使用 SQLite。自研消息引擎支持嵌入式和独立 HTTP RPC 两种运行方式，负责消息历史、编辑和会话最新消息；用户、会话成员和文件元数据仍在 SQLite。请在**新的测试实例**中启用：已有 SQLite 消息的实例会拒绝切换，目前没有历史迁移工具。

- **嵌入式**：在 `lingcat_data/config.json` 中添加 `"message_storage": { "mode": "embedded" }`，然后正常启动服务端。日志写入 `lingcat_data/message_storage/`。
- **独立 RPC**：为两个进程配置同一个随机 `LINGCAT_STORAGE_TOKEN`（至少 32 个可见 ASCII 字符）。在仓库根目录运行 `npm run storage-server`，或进入 `apps/storage-server/` 运行 `npm start`。再在灵猫的 `lingcat_data/config.json` 中添加 `"message_storage": { "mode": "remote", "url": "http://127.0.0.1:3602" }` 并运行 `npm run server`。

存储服务端由 [`apps/storage-server/config.ts`](apps/storage-server/config.ts) 读取 `lingcat_storage/config.json`，可配置自己的监听地址和数据目录：

```json
{
    "hostname": "127.0.0.1",
    "port": 3602,
    "data_dir": "./lingcat_storage"
}
```

以上也是默认值。配置文件和数据目录的相对路径都以存储进程的工作目录为准。可通过 `LINGCAT_STORAGE_CONFIG` 指定配置文件，或用 `LINGCAT_STORAGE_HOST`、`LINGCAT_STORAGE_PORT`、`LINGCAT_STORAGE_DIR` 覆盖对应字段。存储服务也可从配置文件的 `token` 字段读取令牌，环境变量优先；灵猫主进程仍从 `LINGCAT_STORAGE_TOKEN` 读取。跨机器使用时将 RPC 放在私网内，并通过 HTTPS 代理访问；`/internal/storage/v1/messages` 不应挂到公开的客户端入口。

引擎在追加日志刷盘后才确认写入，远程追加重试会复用同一个请求 ID。每份日志只允许一个写入进程；异常退出后如果留下 `messages-v1.lock`，确认原进程已停止后再手动删除锁文件并重启。当前在内存中维护消息索引和去重记录，重启时重放全部日志，适合验证单节点行为。

运行 `npm run test-storage` 可验证嵌入式、RPC、日志重放和丢失响应后的重试。

只部署存储服务时，可以在一份干净的检出中只安装其运行依赖：

```bash
npm ci --workspace lingcat-storage --omit=dev
npm run storage-server
```

根目录的 `npm install` 用于全仓开发；`--omit=dev` 单独使用不会限制工作区范围。现代 Yarn 的对应命令是 `yarn workspaces focus lingcat-storage --production`，需要项目先采用 Yarn 并生成 `yarn.lock`。

## LiveKit 功能部署

会议 / 语音 / 屏幕共享 / 摄像头功能依赖 **LiveKit**. 

### 1. 下载并启动 LiveKit Server

去 [LiveKit Releases](https://github.com/livekit/livekit/releases/) 下载对应平台的服务端, 解压后:

```bash
cd /path/to/livekit-server

# 生成 API Key 和 Secret
./livekit-server generate-keys
# 输出示例:
# API Key:    APIxxxxxxxxxxxx
# API Secret: secretxxxxxxxxxxxxxxxxxxxxxxxx

# 启动服务端 (注意冒号两侧不要有空格)
./livekit-server --keys "APIxxxxxxxxxxxx:secretxxxxxxxxxxxxxxxxxxxxxxxx"
```

### 2. 配置

编辑 `lingcat_data/config.json`, 添加以下字段:

```json
{
    "livekit_enabled": true,
    "livekit_url": "same-origin",
    "livekit_api_key": "APIxxxxxxxxxxxx",
    "livekit_api_secret": "secretxxxxxxxxxxxxxxxxxxxxxxxx",
    "livekit_http_url": "http://localhost:7880",
    "max_meeting_participants": 6,
    "meeting_token_ttl_seconds": 7200
}
```

| 字段 | 说明 |
|------|------|
| `livekit_enabled` | `false` 时所有会议接口返回 403, 前端自动隐藏会议按钮 |
| `livekit_url` | `"same-origin"`（走 Nginx 反代）或 `"wss://livekit.example.com"`（直连） |
| `livekit_api_key` / `livekit_api_secret` | 与 LiveKit Server 的 `--keys` 保持一致 |
| `livekit_http_url` | 服务端调用 LiveKit HTTP API 的地址（默认 `http://localhost:7880`） |
| `max_meeting_participants` | 单个会议房间的人数上限 |
| `meeting_token_ttl_seconds` | 会议 Token 的有效期（秒） |

### 3. 网络要求

LiveKit 需要以下端口对客户端可达:

| 端口 | 协议 | 用途 |
|------|------|------|
| 7880 | TCP | 信令 WebSocket / HTTP API |
| 7881 | TCP | WebRTC over TCP（UDP 不通时兜底） |
| 7882 | UDP | WebRTC 媒体流（主要通道, **必须开放**） |

> **只开放 TCP 端口会导致 WebRTC 走 TCP 兜底**, 能连接但延迟高、丢包重传严重. 生产环境务必开放 **UDP 7882**. 
>
> 如果服务器有公网 IP, 启动 LiveKit 时加 `--node-ip <公网IP>`, 或配置文件里设置 `rtc.use_external_ip: true`. 

### 4. 反向代理（仅 `same-origin` 模式）

如果 `livekit_url` 设为 `"same-origin"`, 客户端会连接到 `wss://<当前页面域名>/rtc`, 需要 Nginx 转发:

```nginx
location /rtc {
    proxy_pass http://127.0.0.1:7880;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
}
```

> `$connection_upgrade` 变量需要在 `http {}` 块中定义. Nginx 官方默认配置已包含, 如果自建配置缺失, 可添加:
>
> ```nginx
> map $http_upgrade $connection_upgrade {
>     default upgrade;
>     ''      close;
> }
> ```

`/rtc` 反代只解决信令, **媒体流仍然直连 LiveKit 的 UDP 7882 端口**, 这部分无法通过 Nginx 代理, 必须在防火墙放行. 

## Nginx 反代

```nginx
# /etc/nginx/http.d/lingcat.conf

http {
    client_max_body_size 16m; # 设置的 chunk_size
    proxy_request_buffering off; # 关闭 Nginx 的请求体缓冲, 防止文件上传 PATCH 卡死或者内存暴涨
    
    server {
        listen 443 ssl;
        server_name lingcat.example.com;

        ssl_certificate     /path/to/cert.pem;
        ssl_certificate_key /path/to/key.pem;

        # 应用主入口
        location / {
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection $connection_upgrade;
            proxy_set_header Host $http_host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_set_header Range $http_range;
            proxy_set_header If-Range $http_if_range;
            proxy_redirect off;
            proxy_buffering off;

            proxy_pass http://127.0.0.1:3601;
        }

        # LiveKit 信令 (仅 same-origin 模式需要)
        location /rtc {
            proxy_pass http://127.0.0.1:7880;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection $connection_upgrade;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
        }
    }
}
```

## 目录结构

```
LingCat/
├── apps/
│   ├── main-server/             主服务入口：监听和进程生命周期
│   ├── storage-server/          独立存储服务入口、配置和 HTTP RPC 接入
│   ├── web-client/              Web 端 (React + Vite)
│   ├── android/                 Android 客户端
│   ├── desktop-electron/        Electron 桌面端
│   └── desktop-native/          .NET 原生桌面端
├── packages/
│   ├── server-core/             主服务实现：HTTP、WS 和现有业务代码
│   ├── storage-engine/          可嵌入的消息日志引擎
│   ├── storage-api/             存储接口、数据类型和 HTTP RPC 客户端
│   ├── protocol/                协议定义 (Protobuf + TypeScript)
│   ├── client-protocol/         客户端协议实现
│   ├── client-protocol-csharp/  C# 客户端协议
│   └── shared/                  共享工具
├── vendor/
│   ├── mdui-patched/            魔改 MDUI
│   ├── mewui-material/          MewUI Material 组件
│   └── livekit-mewui/           LiveKit MewUI 绑定
├── assets/                      图标和设计资源
├── test/                        集成与存储测试
└── lingcat_data/                运行时数据 (数据库 / 密钥 / 上传文件)
```


## [License](./license)
