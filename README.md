# Vault2FA 单用户版

一个人使用的自托管 TOTP 验证器。支持扫码、手动添加、离线取码和多设备同步。一个实例只有一个保险库。需要多个独立账号时，参见[升级到多用户版](#升级到多用户版)。

| 分支 | 镜像 | 存储 |
| --- | --- | --- |
| `single` | `ghcr.io/lizhenmiao/vault2fa:single` | 本地文件、Git 或 WebDAV |
| [`master`](https://github.com/lizhenmiao/Vault2FA/tree/master) | `ghcr.io/lizhenmiao/vault2fa:latest` | PostgreSQL |

## 快速部署

1. 把 [docker-compose.example.yml](docker-compose.example.yml) 复制到独立目录并改名为 `docker-compose.yml`。默认使用本地文件。若使用 Git 或 WebDAV，修改 `STORAGE_TYPE` 并填写对应的后端环境变量。请使用私有存储，妥善保管配置。
2. 在该目录执行以下命令。

```powershell
docker compose pull
docker compose up -d
```

3. 在本机打开 http://127.0.0.1:3000 。远程访问时，请将 HTTPS 反向代理指向该地址。首次创建保险库时，离线保存恢复码，再确认进入。刷新或锁定后需要重新输入登录密码。

## 使用与备份

在账户的更多操作中选择「编辑」或「导出二维码」，在本机验证登录密码。编辑时点击密钥框右侧的眼睛显示或隐藏密钥。二维码图片和剪贴板内容都可能泄露密钥，请勿分享。

确认最近的改动已同步，再复制加密文件 `vault.json`。请私密保存完整文件，文件中含用户名和认证信息。

| 存储 | 加密文件位置 |
| --- | --- |
| 本地 | 示例配置的 `./data/vault.json` |
| Git | 私有仓库根目录的 `vault.json`，下载原始文件 |
| WebDAV | `WEBDAV_PATH` 目录的 `vault.json` |

## 升级到多用户版

可以直接导入单用户版加密文件，无需安装中间版本。只把镜像标签换成 `latest` 无法把文件转换为 PostgreSQL 数据。

1. 按上表取得 `vault.json`，保留单用户实例及原始文件。
2. 按[多用户版快速开始](https://github.com/lizhenmiao/Vault2FA/tree/master#多用户版快速开始)在独立目录部署，注册账号并保存新的恢复码。两个版本同时运行时，使用不同的宿主机端口和访问地址。
3. 在多用户版首页选「导入备份」，选择文件，输入单用户版登录密码或选择恢复码方式。点「解密并预览」，核对账户后点「确认导入」。解密只在本机进行。重复条目会跳过，已删除条目默认不选。
4. 核对账户数量，并对比两端同一时刻的验证码。确认无误后再停用单用户版。

如果浏览器仍保留同一访问地址下的单用户保险库，也可以在「备份来源」选择读取当前浏览器的保险库。不同域名、端口或浏览器请用文件导入。
