// 移动云盘（139）驱动：按 AList 的 139Yun(personal) 协议实现。
//
// 认证有两种给法，任选其一：
//   1) cookie：从 yun.139.com 复制的整段 Cookie（需要含 ORCHES-C-TOKEN 与 ORCHES-I-ACCOUNT-ENCRYPT）
//   2) authorization：请求头里那条 Basic 后面的 base64（形如 pc:<账号>:<令牌>）
//
// 协议要点（与 AList drivers/139 一致）：
//   * 先 POST https://user-njs.yun.139.com/user/route/qryRoutePolicy 拿到个人云的主机名
//     （routePolicyList 里 modName == "personal" 的 httpsUrl）
//   * 之后所有业务请求打在该主机上：POST /file/list、/file/getDownloadUrl、/file/create …
//   * 每个请求带 mcloud-sign: "<ts>,<rand>,<sign>"，sign = MD5(
//       MD5(base64(排序后的 encodeURIComponent(body))) + MD5(ts + ":" + rand) ) 转大写
//
// 路径约定：139 的接口只认 fileId，而本站到处用的是「名字路径」
// （/用户上传/张三/2026-12/IMG.jpg，媒体表里存的也是这个），
// 直接把名字当 fileId 发过去会得到「请求参数不合法(00010002)」。
// 所以所有入口都先 resolve() 把路径逐段翻译成 fileId，id 路径与名字路径都认。
import { createReadStream } from "node:fs";
import { stat as statFile } from "node:fs/promises";
import { createHash, randomBytes, createDecipheriv } from "node:crypto";

const ROUTE_HOST = "https://user-njs.yun.139.com";
const ROUTE_PATH = "/user/route/qryRoutePolicy";

// 网页端 single_login_flag=1 时，Cookie 里的 ORCHES-C-TOKEN 是 AES-128-ECB/Pkcs7
// 加密过的 authToken，密钥是前端常量 C_ENCRYPT_CODE。解出来的才是接口要的令牌。
const C_ENCRYPT_CODE = "c7lXOigXahPnTViq";

export const decryptCookieToken = (raw) => {
  try {
    const decipher = createDecipheriv("aes-128-ecb", Buffer.from(C_ENCRYPT_CODE, "utf8"), null);
    const text = Buffer.concat([decipher.update(Buffer.from(raw, "base64")), decipher.final()]).toString("utf8");
    return /^[\x20-\x7e]+$/.test(text) ? text : "";
  } catch {
    return "";
  }
};

const md5 = (value) => createHash("md5").update(value).digest("hex");

// 允许出现在请求头里的字符：ASCII 可见字符 + 空格
const HEADER_SAFE = /^[\x20-\x7e]*$/;

const tsNow = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

const randStr = () => randomBytes(8).toString("hex");

function calSign(body, ts, rand) {
  const encoded = encodeURIComponent(body);
  const sorted = [...encoded].sort().join("");
  const digest = md5(Buffer.from(sorted, "utf8").toString("base64"));
  return md5(digest + md5(`${ts}:${rand}`)).toUpperCase();
}

function parseCookies(raw) {
  const map = new Map();
  const skipped = [];
  for (const part of String(raw).split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (!name) continue;
    const value = part.slice(index + 1).trim();
    // 网页复制常把长值截断成「…」，这种个别字段直接丢掉，不影响核心凭据。
    if (/[^\x00-\x7f]/.test(value)) {
      skipped.push(name);
      continue;
    }
    map.set(name, value);
  }
  map.skipped = skipped;
  return map;
}

function decodeBase64Text(value) {
  try {
    return Buffer.from(String(value), "base64").toString("utf8").trim();
  } catch {
    return "";
  }
}

// 把用户给的东西拆成账号 + 令牌。
// cookie 模式下：ORCHES-I-ACCOUNT-ENCRYPT 解出来是账号（手机号），
// ORCHES-C-TOKEN 需要 AES 解密才是接口认的 authToken。
function credentialsOf(cfg) {
  let authorization = String(cfg.authorization || "").trim();
  let account = String(cfg.username || cfg.account || "").trim();
  let token = String(cfg.token || "").trim();
  let source = authorization ? "authorization" : "";

  if (authorization.toLowerCase().startsWith("basic ")) {
    authorization = authorization.slice(6).trim();
  }

  if (!authorization && cfg.cookie) {
    const jar = parseCookies(cfg.cookie);
    const rawToken = jar.get("ORCHES-C-TOKEN") || "";
    token = token || decryptCookieToken(rawToken) || rawToken;
    account = account || decodeBase64Text(jar.get("ORCHES-I-ACCOUNT-ENCRYPT")) || "";
    source = token ? "cookie" : "";
  }

  if (authorization && (!account || !token)) {
    const decoded = decodeBase64Text(authorization);
    const parts = decoded.split(":");
    if (parts.length >= 3) {
      account = account || parts[1];
      token = token || parts.slice(2).join(":");
    }
  }

  if (account && token) authorization = Buffer.from(`pc:${account}:${token}`).toString("base64");

  return { authorization, account, token, source };
}

// 统一成 /a/b 的形式：去重复斜杠、去首尾斜杠，空路径当根
const normalize = (input) => {
  const parts = String(input || "")
    .split("/")
    .filter((part) => part && part !== ".");
  return "/" + parts.join("/");
};

const joinPath = (dir, fileId) => `${dir === "/" || dir === "" ? "" : dir.replace(/\/+$/, "")}/${fileId}`;

export function yun139Driver(cfg = {}) {
  const rawCookie = String(cfg.cookie || "");
  if (rawCookie && !/ORCHES-C-TOKEN|ORCHES-I-ACCOUNT-ENCRYPT/i.test(rawCookie)) {
    throw Object.assign(
      new Error("Cookie 里没找到 ORCHES-C-TOKEN / ORCHES-I-ACCOUNT-ENCRYPT，请确认复制的是 yun.139.com 的整段 Cookie"),
      { status: 400 },
    );
  }

  const saved = credentialsOf(cfg);
  let authorization = saved.authorization;
  let account = saved.account;
  let token = saved.token;
  // 139 个人云的根目录 ID 就是字符串 "root"，不是空串也不是 -1
  const rootFolderId = String(cfg.root_folder_id || "").trim() || "root";

  if (!authorization) {
    const dropped = rawCookie ? parseCookies(rawCookie).skipped || [] : [];
    const tail = dropped.length
      ? `（Cookie 里被截断的字段：${dropped.join("、")}；核心的 ORCHES-C-TOKEN / ORCHES-I-ACCOUNT-ENCRYPT 需要完整）`
      : "";
    throw Object.assign(new Error(`139 缺少凭据：请填 Cookie，或填请求头里的 authorization${tail}`), { status: 400 });
  }
  if (!HEADER_SAFE.test(authorization)) {
    throw Object.assign(
      new Error("139 凭据含有中文或省略号（…），说明复制时被截断了：请重新复制完整的 Cookie / authorization"),
      { status: 400 },
    );
  }

  let host = "";

  const headers = (body, sign) => ({
    accept: "application/json, text/plain, */*",
    authorization: `Basic ${authorization}`,
    caller: "web",
    "cms-device": "default",
    "mcloud-channel": "1000101",
    "mcloud-client": "10701",
    "mcloud-route": "001",
    "mcloud-sign": sign,
    "mcloud-version": "7.14.0",
    "x-deviceinfo": "||9|7.14.0|chrome|120.0.0.0|||windows 10||zh-CN|||",
    "x-huawei-channelsrc": "10000034",
    "x-inner-ntwk": "2",
    "x-m4c-caller": "PC",
    "x-m4c-src": "10002",
    "x-svctype": "1",
    "x-yun-api-version": "v1",
    "x-yun-app-channel": "10000034",
    "x-yun-channel-source": "10000034",
    "x-yun-client-info": "||13|7.14.0|chrome|120.0.0.0|||windows 10||zh-CN|||dW5kZWZpbmVk||",
    "x-yun-module-type": "100",
    "x-yun-svc-type": "1",
    "content-type": "application/json",
    ...(body === null ? {} : { "content-length": String(Buffer.byteLength(body)) }),
  });

  const send = async (url, body) => {
    const ts = tsNow();
    const rand = randStr();
    const payload = body === null ? "" : JSON.stringify(body);
    const sign = `${ts},${rand},${calSign(payload, ts, rand)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: headers(body === null ? null : payload, sign),
      body: body === null ? undefined : payload,
    });
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {}
    if (!res.ok || (data && data.success === false)) {
      const message = data?.message || data?.error_msg || data?.msg || text.slice(0, 200);
      if (/权限|登录|鉴权|失效|过期|unauthorized|forbidden/i.test(String(message)) || res.status === 401 || res.status === 403) {
        throw Object.assign(
          new Error(`139 凭据无效或已过期（${message}）：请到 yun.139.com 重新登录后复制新的 Cookie / Authorization`),
          { status: 502 },
        );
      }
      // 00010002 = 参数不合法，最常见的就是 fileId 不是真的 fileId（路径对不上）
      const hint = /00010002/.test(String(message)) ? "（fileId 或目录已失效，刷新一下目录再试）" : "";
      throw Object.assign(new Error(`139 请求失败（${res.status}）：${message}${hint}`), { status: 502 });
    }
    return data;
  };

  const ensureHost = async () => {
    if (host) return host;
    const data = await send(`${ROUTE_HOST}${ROUTE_PATH}`, {
      userInfo: { userType: 1, accountType: 1, accountName: account },
      modAddrType: 1,
    });
    const list = data?.data?.routePolicyList || [];
    const personal = list.find((item) => item.modName === "personal" && item.httpsUrl);
    if (!personal) {
      throw Object.assign(new Error("139 没有返回个人云主机，凭据可能已失效"), { status: 502 });
    }
    host = String(personal.httpsUrl).replace(/\/+$/, "");
    return host;
  };

  const call = async (path, payload) => {
    const base = await ensureHost();
    const data = await send(`${base}${path}`, payload);
    return data?.data ?? data;
  };

  const ROOT = { path: "/", fileId: rootFolderId, name: "移动云盘", isDir: true, size: 0, modified: null, thumb: null };

  // 目录内容缓存：同一个请求里 stat()/prettyPath 会反复列同一层
  const childrenCache = new Map();
  // 路径 → 节点 的解析缓存，名字路径改完名/移动后要清掉
  const pathCache = new Map();
  const LIST_MS = 3000;
  const PATH_MS = 60 * 1000;
  const clearCaches = () => {
    childrenCache.clear();
    pathCache.clear();
  };

  // 按 parentFileId 列一层（分页拉全），返回不带 path 的原始条目
  const childrenOf = async (parentFileId, fresh = false) => {
    if (!fresh) {
      const hit = childrenCache.get(parentFileId);
      if (hit && Date.now() - hit.at < LIST_MS) return hit.items;
    }
    const items = [];
    let cursor = "";
    for (let page = 0; page < 200; page += 1) {
      const data = await call("/file/list", {
        imageThumbnailStyleList: ["Small", "Large"],
        orderBy: "updated_at",
        orderDirection: "DESC",
        pageInfo: { pageCursor: cursor, pageSize: 100 },
        parentFileId,
      });
      for (const item of data?.items || []) {
        items.push({
          name: item.name || item.fileName || "",
          fileId: item.fileId,
          isDir: item.type === "folder",
          size: Number(item.size || 0),
          modified: item.updatedAt || item.createdAt || null,
          // 新个人云返回 thumbnailUrls（对象数组），老接口是 thumbnails，两种都兜一下
          thumb: item.thumbnailUrls?.[0]?.url || item.thumbnails?.[0]?.url || null,
        });
      }
      cursor = data?.nextPageCursor || "";
      if (!cursor) break;
    }
    childrenCache.set(parentFileId, { at: Date.now(), items });
    return items;
  };

  // 把任意路径翻译成 139 的节点。每一段先按 fileId 匹配，再按名字匹配，
  // 这样「浏览列表拿到的 id 路径」和「媒体表里的名字路径」都能走通。
  const resolve = async (target) => {
    const clean = normalize(target);
    if (clean === "/") return ROOT;
    const hit = pathCache.get(clean);
    if (hit && Date.now() - hit.at < PATH_MS) return hit.node;
    let node = ROOT;
    for (const segment of clean.split("/").filter(Boolean)) {
      const items = await childrenOf(node.fileId);
      const found = items.find((item) => item.fileId === segment) || items.find((item) => item.name === segment);
      if (!found) {
        throw Object.assign(new Error(`139 里找不到「${segment}」（${clean}）`), { status: 404 });
      }
      node = {
        path: joinPath(node.path, found.fileId),
        fileId: found.fileId,
        name: found.name,
        isDir: found.isDir,
        size: found.size,
        modified: found.modified,
        thumb: found.thumb,
      };
    }
    pathCache.set(clean, { at: Date.now(), node });
    return node;
  };

  return {
    name: "yun139",

    async list(dir = "/") {
      const clean = normalize(dir);
      const node = await resolve(clean);
      if (!node.isDir) throw Object.assign(new Error(`139「${node.name}」不是目录`), { status: 400 });
      const items = await childrenOf(node.fileId);
      // 子项路径用「名字」拼（和本地/WebDAV 驱动一致）：
      // 媒体表里存的是名字路径，前台的目录权限也是按名字路径判的，
      // 这里若返回 fileId，成员进自己的目录会被判成越界。
      const prefix = clean === "/" ? "" : clean;
      return items.map((item) => ({ ...item, path: joinPath(prefix, item.name) }));
    },

    async stat(target) {
      const clean = normalize(target);
      try {
        const node = await resolve(clean);
        return { ...node, path: clean };
      } catch (error) {
        // 找不到就是 null（调用方靠它判断重名/是否存在），别的错误照旧抛
        if (error.status === 404) return null;
        throw error;
      }
    },

    async ensureDir(target) {
      const clean = normalize(target);
      if (clean === "/") return "/";
      let node = ROOT;
      for (const name of clean.split("/").filter(Boolean)) {
        const items = await childrenOf(node.fileId);
        const found = items.find((item) => item.isDir && (item.name === name || item.fileId === name));
        if (found) {
          node = { path: joinPath(node.path, found.fileId), fileId: found.fileId, name: found.name, isDir: true };
          continue;
        }
        const created = await call("/file/create", { parentFileId: node.fileId, name, type: "folder" });
        const fileId = created?.fileId || created?.fileID;
        if (!fileId) throw Object.assign(new Error("139 新建目录失败（没有返回 fileId）"), { status: 502 });
        clearCaches();
        node = { path: joinPath(node.path, fileId), fileId, name, isDir: true };
      }
      return clean;
    },

    async mkdir(target) {
      return this.ensureDir(target);
    },

    async download(target) {
      const node = await resolve(target);
      if (node.isDir) throw Object.assign(new Error(`139「${node.name}」是目录，不能下载`), { status: 400 });
      const data = await call("/file/getDownloadUrl", { fileId: node.fileId });
      const url = data?.cdnUrl || data?.url;
      if (!url) throw Object.assign(new Error("139 没有返回下载地址"), { status: 502 });
      const res = await fetch(url);
      if (!res.ok) throw Object.assign(new Error(`139 下载失败（${res.status}）`), { status: 502 });
      return {
        stream: res.body,
        size: Number(res.headers.get("content-length") || 0),
        mime: res.headers.get("content-type") || "application/octet-stream",
      };
    },

    async write(target, { filePath }) {
      const info = await statFile(filePath);
      const clean = normalize(target);
      const name = clean.split("/").filter(Boolean).pop();
      const parentPath = clean.slice(0, clean.lastIndexOf("/")) || "/";
      // 父目录必须先存在：名字路径在这里同样要翻译成 fileId
      const parent = await resolve(parentPath);
      if (!parent.isDir) throw Object.assign(new Error(`139「${parent.name}」不是目录`), { status: 400 });

      const hash = createHash("sha256");
      await new Promise((resolveHash, reject) => {
        createReadStream(filePath)
          .on("data", (chunk) => hash.update(chunk))
          .on("end", resolveHash)
          .on("error", reject);
      });
      const contentHash = hash.digest("hex").toUpperCase();

      const partSize = info.size > 30 * 1024 ** 3 ? 512 * 1024 ** 2 : 100 * 1024 ** 2;
      const partInfos = [];
      for (let offset = 0, index = 0; offset < info.size; offset += partSize, index += 1) {
        partInfos.push({
          partNumber: index + 1,
          partSize: Math.min(partSize, info.size - offset),
          offset,
        });
      }

      const created = await call("/file/create", {
        parentFileId: parent.fileId,
        name,
        type: "file",
        size: info.size,
        fileRenameMode: "auto_rename",
        contentHash,
        contentHashAlgorithm: "SHA256",
        partInfos,
      });
      const fileId = created?.fileId;
      const uploads = created?.partInfos || created?.uploadUrls || [];
      if (!fileId) {
        const why = created?.message || created?.code || "没有返回 fileId";
        throw Object.assign(new Error(`139 创建上传任务失败（${why}）`), { status: 502 });
      }

      // 秒传：同名同哈希（exist）或云端已有这份数据（rapidUpload）时不返回分片地址，
      // 文件其实已经在网盘里了，不用再传，也不用 complete。
      if (!uploads.length) {
        clearCaches();
        return { path: clean, size: info.size };
      }

      // 上传地址是预签名 URL，分片长度必须用我们自己声明的值（响应里的 partSize 是 null）
      for (const part of uploads) {
        const number = Number(part.partNumber);
        const local = partInfos.find((item) => item.partNumber === number) || partInfos[0];
        const start = local.offset;
        const length = local.partSize;
        const res = await fetch(part.uploadUrl, {
          method: "PUT",
          headers: { "content-type": "application/octet-stream", "content-length": String(length) },
          body: createReadStream(filePath, { start, end: start + length - 1 }),
          duplex: "half",
        });
        if (!res.ok) {
          const detail = await res.text().catch(() => "");
          throw Object.assign(new Error(`139 分片上传失败（${res.status}）${detail.slice(0, 120)}`), { status: 502 });
        }
      }

      await call("/file/complete", {
        fileId,
        uploadId: created?.uploadId,
        contentHash,
        contentHashAlgorithm: "SHA256",
      });
      clearCaches();
      return { path: clean, size: info.size };
    },

    async rename(target, newName) {
      const clean = normalize(target);
      const node = await resolve(clean);
      await call("/file/update", { fileId: node.fileId, name: newName });
      clearCaches();
      const dir = clean.slice(0, clean.lastIndexOf("/")) || "/";
      return joinPath(dir, newName);
    },

    async move(target, destinationDir) {
      const clean = normalize(target);
      const node = await resolve(clean);
      const destPath = normalize(destinationDir || "/");
      const dest = await resolve(destPath);
      if (!dest.isDir) throw Object.assign(new Error(`139「${dest.name}」不是目录`), { status: 400 });
      await call("/file/batchMove", { fileIds: [node.fileId], toParentFileId: dest.fileId });
      clearCaches();
      return joinPath(destPath === "/" ? "" : destPath, node.name);
    },

    async remove(target) {
      const node = await resolve(target);
      await call("/recyclebin/batchTrash", { fileIds: [node.fileId] });
      clearCaches();
      return true;
    },

    async probe() {
      const items = await this.list("/");
      return { host, account, items: items.length };
    },
  };
}
