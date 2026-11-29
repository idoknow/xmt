// 管理台（AList 风格）的页面骨架与四个分页：文件 / 存储 / 成员 / 设置。
import { DRIVERS } from "./drives.mjs";

const ICON = {
  dir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h7A1.5 1.5 0 0 1 19 10v7a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 3 17z"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l4.5-4.5L13 17l3-3 4 4"/></svg>',
  video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M10.5 9.5l4.5 2.5-4.5 2.5z"/></svg>',
  audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M9 17V6.5l8-1.5V15"/><circle cx="7" cy="17" r="2"/><circle cx="15" cy="15" r="2"/></svg>',
  pdf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M6 3.5h7l5 5v12H6z"/><path d="M13 3.5V9h5"/><path d="M9 14h6M9 17h4"/></svg>',
  archive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M4 6.5h16v13H4z"/><path d="M4 6.5L6 3.5h12l2 3"/><path d="M10.5 11h3"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M6 3.5h7l5 5v12H6z"/><path d="M13 3.5V9h5"/></svg>',
};

const iconKind = (name) => {
  const ext = String(name).toLowerCase().split(".").pop();
  if (["png", "jpg", "jpeg", "webp", "gif", "avif", "heic", "bmp"].includes(ext)) return "image";
  if (["mp4", "webm", "mov", "m4v", "mkv"].includes(ext)) return "video";
  if (["mp3", "wav", "flac", "aac", "m4a", "ogg"].includes(ext)) return "audio";
  if (ext === "pdf") return "pdf";
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return "archive";
  return "file";
};

const iconOf = (kind) => `<span class="a-ico a-ico--${kind}" aria-hidden="true">${ICON[kind] || ICON.file}</span>`;
import { displayName, escapeHtml as e } from "./util.mjs";
import { assetVersion, avatarTag, driveFieldSpecs, fmtSize, shell } from "./ui.mjs";

const NAV = [
  { key: "files", label: "文件", href: "/memories/admin/files", hint: "浏览、上传、改名、移动" },
  { key: "storages", label: "存储", href: "/memories/admin/storages", hint: "挂载与驱动配置" },
  { key: "users", label: "成员", href: "/memories/admin/users", hint: "QQ 与权限" },
  { key: "tools", label: "在线工具", href: "/memories/admin/tools", hint: "前台工具页的链接清单" },
  { key: "links", label: "分享链接", href: "/memories/admin/links", hint: "资料库链接与提取码" },
  { key: "software", label: "软件", href: "/memories/admin/software", hint: "软件下载与线路" },
  { key: "settings", label: "设置", href: "/memories/admin/settings", hint: "站点与登录" },
];

export function layout({ site, user, section, title, body, scripts = "" }) {
  const nav = NAV.map(
    (item) => `<a class="a-nav__item${item.key === section ? " is-on" : ""}" href="${item.href}">
      <span class="a-nav__label">${e(item.label)}</span>
      <span class="a-nav__hint">${e(item.hint)}</span>
    </a>`,
  ).join("");

  const inner = `
<div class="a-shell">
  <aside class="a-side">
    <a class="a-side__brand" href="/memories">
      <span class="a-side__mark">M</span>
      <span><strong>媒体库</strong><small>管理台</small></span>
    </a>
    <nav class="a-nav">${nav}</nav>
    <div class="a-side__foot">
      <a href="/memories">← 回到媒体库</a>
      <span>${e(displayName(user))}</span>
    </div>
  </aside>
  <main class="a-main">
    <header class="a-head">
      <h1>${e(title)}</h1>
      ${section === "files" ? "" : ""}
    </header>
    ${body}
  </main>
</div>`;

  return shell({
    title,
    site,
    user,
    body: inner,
    bodyClass: "m-page--admin",
    scripts: `<script src="/assets/js/admin.js?v=${assetVersion()}" type="module"></script>${scripts}`,
    head: `<link rel="stylesheet" href="/assets/css/admin.css?v=${assetVersion()}" />`,
  });
}

/* ---------- 文件 ---------- */

const crumbOf = (drive, currentPath, pretty = currentPath) => {
  const parts = String(currentPath || "/").split("/").filter(Boolean);
  const names = String(pretty || "/").split("/").filter(Boolean);
  const base = `/memories/admin/files?drive=${drive.id}`;
  const crumbs = [`<a href="${base}&path=/">根目录</a>`];
  let acc = "";
  parts.forEach((part, index) => {
    acc += `/${part}`;
    crumbs.push(`<a href="${base}&path=${encodeURIComponent(acc)}">${e(names[index] || part)}</a>`);
  });
  return crumbs.join('<span class="a-crumb__sep">/</span>');
};

export function adminFilesPage({
  site,
  user,
  drives,
  drive,
  path: currentPath,
  pretty = currentPath,
  entries,
  notice,
  error,
  quota,
  limit = "",
  limitBytes = 0,
  sortKey = "name",
  sortDir = "asc",
}) {
  const driveTabs = drives
    .map(
      (item) =>
        `<a class="a-chip${drive && item.id === drive.id ? " is-on" : ""}" href="/memories/admin/files?drive=${item.id}&path=/">${e(
          item.name,
        )}<small>${e(DRIVERS[item.driver]?.label || item.driver)}</small></a>`,
    )
    .join("");

  const sortHref = (key) => {
    const dir = key === sortKey && sortDir === "asc" ? "desc" : "asc";
    return `/memories/admin/files?drive=${drive ? drive.id : ""}&path=${encodeURIComponent(currentPath)}&sort=${key}&dir=${dir}`;
  };
  const sortLabel = (key, text) =>
    `<a class="a-sort${key === sortKey ? " is-on" : ""}" href="${sortHref(key)}">${text}${
      key === sortKey ? `<i>${sortDir === "asc" ? "↑" : "↓"}</i>` : ""
    }</a>`;

  const kindOf = (name) =>
    /\.(jpe?g|png|webp|gif|avif|bmp|heic)$/i.test(name)
      ? "image"
      : /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(name)
        ? "video"
        : /\.(mp3|wav|flac|m4a|aac|ogg)$/i.test(name)
          ? "audio"
          : /\.pdf$/i.test(name)
            ? "pdf"
            : "file";

    const rows = entries
    .map((entry) => {
      const kind = entry.isDir ? "dir" : kindOf(entry.name);
      const hiddenFlag = entry.hidden
        ? `<button class="a-btn a-btn--tiny a-btn--warn" type="button" data-show data-path="${e(entry.path)}" title="让成员/游客重新看到">显示</button>`
        : `<button class="a-btn a-btn--tiny" type="button" data-hide data-path="${e(entry.path)}" title="从成员/游客的视图里藏起来">隐藏</button>`;
      const name = entry.isDir
        ? `<a class="a-name a-name--dir" href="/memories/admin/files?drive=${drive.id}&path=${encodeURIComponent(entry.path)}">${e(entry.name)}</a>`
        : `<button class="a-name a-name--file" type="button" data-preview="${e(entry.path)}" data-name="${e(entry.name)}" data-size="${
            entry.size || 0
          }" data-kind="${kind}">${e(entry.name)}</button>`;
      const actions = entry.isDir
        ? `<button class="a-btn a-btn--tiny" type="button" data-info="${e(entry.path)}" data-name="${e(entry.name)}" data-kind="dir">详情</button>
           <button class="a-btn a-btn--tiny" type="button" data-share="${e(entry.path)}" data-name="${e(entry.name)}">分享</button>
           <button class="a-btn a-btn--tiny" type="button" data-rename="${e(entry.path)}" data-name="${e(entry.name)}">改名</button>
           <button class="a-btn a-btn--tiny a-btn--danger" type="button" data-remove="${e(entry.path)}" data-name="${e(
             entry.name,
           )}">删除</button>`
        : `<button class="a-btn a-btn--tiny" type="button" data-preview="${e(entry.path)}" data-name="${e(entry.name)}" data-size="${
            entry.size || 0
          }" data-kind="${kind}">预览</button>
           <button class="a-btn a-btn--tiny" type="button" data-info="${e(entry.path)}" data-name="${e(entry.name)}" data-kind="${kind}">详情</button>
           <button class="a-btn a-btn--tiny" type="button" data-share="${e(entry.path)}" data-name="${e(entry.name)}">分享</button>
           <a class="a-btn a-btn--tiny" href="/memories/admin/files/raw?drive=${drive.id}&path=${encodeURIComponent(
             entry.path,
           )}&download=1">下载</a>
           <button class="a-btn a-btn--tiny" type="button" data-rename="${e(entry.path)}" data-name="${e(entry.name)}">改名</button>
           <button class="a-btn a-btn--tiny a-btn--danger" type="button" data-remove="${e(entry.path)}" data-name="${e(
             entry.name,
           )}">删除</button>`;
      return `<tr data-path="${e(entry.path)}" data-dir="${entry.isDir ? "1" : "0"}" data-kind="${kind}">
        <td class="a-cell-name"><button type="button" class="a-tick" data-pick data-value="${e(entry.path)}" ${
          entry.isDir ? 'data-dir="1"' : ""
        } aria-pressed="false" aria-label="选择 ${e(entry.name)}"></button><span class="a-cell-name__main">${iconOf(kind)}${name}${entry.hidden ? '<span class="a-flag">已隐藏</span>' : ""}</span></td>
        <td class="a-cell-path a-mono" hidden>${e(entry.display || entry.path)}</td>
        <td class="a-num">${entry.isDir ? "—" : fmtSize(entry.size)}</td>
        <td class="a-mono">${entry.modified ? e(String(entry.modified).slice(0, 16).replace("T", " ")) : "—"}</td>
        <td class="a-actions"><div class="a-actions__row">${actions}${hiddenFlag}</div></td>
      </tr>`;
    })
    .join("");

  
const cards = entries
    .map((entry) => {
      const kind = entry.isDir ? "dir" : kindOf(entry.name);
      const hiddenFlag = entry.hidden
        ? `<button class="a-btn a-btn--tiny a-btn--warn" type="button" data-show data-path="${e(entry.path)}" title="让成员/游客重新看到">显示</button>`
        : `<button class="a-btn a-btn--tiny" type="button" data-hide data-path="${e(entry.path)}" title="从成员/游客的视图里藏起来">隐藏</button>`;
      const raw = `/memories/admin/files/raw?drive=${drive.id}&path=${encodeURIComponent(entry.path)}`;
      const thumb =
        kind === "image"
          ? `<img src="${raw}" alt="${e(entry.name)}" loading="lazy" decoding="async" />`
          : `<span class="a-grid__ico a-grid__ico--${kind}">${kind === "dir" ? ICON.dir : ICON[kind] || ICON.file}</span>`;
      return `<div class="a-grid__card" data-path="${e(entry.path)}" data-dir="${entry.isDir ? "1" : "0"}" data-kind="${kind}" data-name="${e(
        entry.name,
      )}" data-size="${entry.size || 0}">
        <figure class="a-grid__fig">${thumb}</figure>
        <span class="a-grid__name">${e(entry.name)}</span>
        <span class="a-grid__meta">${entry.isDir ? "目录" : fmtSize(entry.size)}</span>
      </div>`;
    })
    .join("");

  const body = `
  <div class="a-bar a-bar--tabs">${driveTabs}</div>
  ${notice ? `<p class="a-note a-note--ok">${e(notice)}</p>` : ""}
  ${error ? `<p class="a-note a-note--bad">${e(error)}</p>` : ""}
  ${
    drive
      ? `<div class="a-crumb">${crumbOf(drive, currentPath, pretty)}</div>
  <div class="a-toolbar">
    <label class="a-btn a-btn--primary"><input type="file" multiple data-upload hidden />上传</label>
    <button class="a-btn" type="button" data-mkdir>新建文件夹</button>
    ${limit ? `<span class="a-hint a-limit" data-upload-limit data-max-bytes="${Number(limitBytes) || 0}">${e(limit)}</span>` : ""}
    <span class="a-toolbar__spacer"></span>
    <span class="a-sorts">${sortLabel("name", "名称")}${sortLabel("size", "大小")}${sortLabel("time", "时间")}</span>
  </div>
  <div class="a-selbar" data-selbar hidden>
    <span class="a-selbar__count" data-sel-count>已选 0 项</span>
    <button class="a-btn a-btn--tiny" type="button" data-batch="move">移动</button>
    <button class="a-btn a-btn--tiny" type="button" data-batch="copy">复制</button>
    <button class="a-btn a-btn--tiny" type="button" data-batch="pack">打包</button>
    <button class="a-btn a-btn--tiny" type="button" data-batch="share">分享</button>
    <button class="a-btn a-btn--tiny" type="button" data-batch="download">下载</button>
    <button class="a-btn a-btn--tiny a-btn--danger" type="button" data-batch="remove">删除</button>
    <span class="a-toolbar__spacer"></span>
    <button class="a-btn a-btn--tiny" type="button" data-clear>取消选择</button>
  </div>
  <div class="a-up" data-upload-progress hidden><div class="a-up__bar"><i data-upload-bar></i></div><span data-upload-note></span></div>
  <div class="a-views" data-views role="group" aria-label="视图">
    <button class="a-view is-on" type="button" data-view="list">列表</button>
    <button class="a-view" type="button" data-view="grid">网格</button>
    <button class="a-view" type="button" data-view="detail">详情</button>
  </div>
  <div class="a-scroll" data-region><table class="a-table a-table--files" data-table data-drive-id="${drive?.id || ""}">
    <thead><tr><th><span class="a-th-name"><button type="button" class="a-tick a-tick--all" data-pick-all aria-pressed="false" aria-label="全选"></button>名称</span></th><th class="a-cell-path" hidden>路径</th><th>大小</th><th>修改时间</th><th></th></tr></thead>
    <tbody>${rows || `<tr><td class="a-empty" colspan="6">这个目录是空的。</td></tr>`}</tbody>
  </table></div>
  <div class="a-grid" data-grid data-region hidden>${cards || '<p class="a-empty">这个目录是空的。</p>'}</div>
  <p class="a-hint">点一行即可选中（按住 Shift 选一段）；删除会直接生效，139 上是进回收站。</p>

  <dialog class="a-dialog" data-dialog>
    <form class="a-dialog__form" data-dialog-form>
      <div class="a-dialog__head">
        <strong data-dialog-title>操作</strong>
        <button class="a-btn a-btn--tiny" type="button" data-dialog-close>关闭</button>
      </div>
      <div class="a-dialog__body" data-dialog-body></div>
      <div class="a-dialog__foot">
        <button class="a-btn" type="button" data-dialog-close>取消</button>
        <button class="a-btn a-btn--primary" type="submit" data-dialog-ok>确定</button>
      </div>
    </form>
  </dialog>`
      : `<p class="a-empty">先在「存储」里添加一个存储。</p>`
  }`;

  return layout({ site, user, section: "files", title: drive ? `${drive.name} · 文件` : "文件", body });
}

/* ---------- 存储 ---------- */

export function adminStoragesPage({ site, user, drives }) {
  const capText = (bytes) => {
    const value = Number(bytes) || 0;
    if (!value) return "未获取";
    if (value >= 1024 ** 4) return `${(value / 1024 ** 4).toFixed(1)} TB`;
    if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(value >= 100 * 1024 ** 3 ? 0 : 1)} GB`;
    return `${Math.max(1, Math.round(value / 1024 ** 2))} MB`;
  };
  const rows = drives
    .map(
      (drive) => `<tr>
      <td><strong>${e(drive.name)}</strong></td>
      <td class="a-mono" data-label="挂载">${e(drive.mount_path || `/ ${drive.name}`)}</td>
      <td data-label="驱动">${e(DRIVERS[drive.driver]?.label || drive.driver)}</td>
      <td class="a-mono" data-label="根">${e(drive.root || "/")}</td>
      <td data-label="说明">${drive.description ? e(drive.description) : '<span class="a-hint">—</span>'}</td>
      <td data-label="容量">${capText(drive.quota_bytes)}</td>
      <td data-label="单文件">${drive.max_file_bytes ? capText(drive.max_file_bytes) : '<span class="a-hint">默认</span>'}</td>
      <td data-label="允许上传">${drive.allow_upload ? '<span class="a-tag a-tag--ok">开放</span>' : '<span class="a-tag">关闭</span>'}</td>
      <td data-label="状态">${drive.enabled ? '<span class="a-tag a-tag--ok">启用</span>' : '<span class="a-tag">停用</span>'}</td>
      <td data-label="可见">${drive.visibility === "public" ? "公开" : "成员"}</td>
      <td data-label="隐藏">${drive.hidden?.length ? `${drive.hidden.length} 个` : "—"}</td>
      <td data-label="前台">${drive.public?.length ? `${drive.public.length} 个目录` : '<span class="a-hint">全部</span>'}</td>
      <td><div class="a-actions__row">
        <a class="a-btn a-btn--tiny" href="/memories/admin/files?drive=${drive.id}&path=/">打开</a>
        <button class="a-btn a-btn--tiny" type="button" data-drive-edit="${drive.id}">编辑</button>
        <button class="a-btn a-btn--tiny" type="button" data-drive-cap="${drive.id}">刷新容量</button>
        <button class="a-btn a-btn--tiny" type="button" data-drive-test="${drive.id}">测试</button>
        <button class="a-btn a-btn--tiny a-btn--danger" type="button" data-drive-del="${drive.id}">删除</button>
      </div></td>
    </tr>`,
    )
    .join("");

  const drivesData = drives.map((drive) => ({
    id: drive.id,
    name: drive.name,
    driver: drive.driver,
    mount_path: drive.mount_path || "",
    root: drive.root || "/",
    description: drive.description || "",
    allow_upload: drive.allow_upload === 0 ? 0 : 1,
    visibility: drive.visibility,
    enabled: Boolean(drive.enabled),
    hidden: drive.hidden || [],
    public: drive.public || [],
    quota_bytes: Number(drive.quota_bytes) || 0,
    max_file_bytes: Number(drive.max_file_bytes) || 0,
    config: JSON.parse(drive.config || "{}"),
  }));

  const body = `
  <div class="a-toolbar a-toolbar--flush">
    <button class="a-btn a-btn--primary" type="button" data-add-toggle>＋ 添加存储</button>
    <span class="a-hint">点一下展开表单；行内「编辑」也会展开同一份表单。</span>
  </div>
  <form class="a-form" data-add-drive data-drive-id="" data-region hidden>
    <p class="a-hint a-form__tip">保存后立即生效：改了 Cookie / Authorization 等凭据，点「保存修改」驱动会自动重新加载，无需重启服务或容器。</p>
    <div class="a-form__grid">
      <label><span>名称</span><input name="name" required placeholder="移动云盘" /></label>
      <label><span>类型</span><select name="driver">${Object.entries(DRIVERS)
        .map(([key, spec]) => `<option value="${key}">${e(spec.label)}</option>`)
        .join("")}</select></label>
      <label><span>挂载路径</span><input name="mount_path" placeholder="/139" /></label>
      <label><span>根路径</span><input name="root" value="/" placeholder="/" /></label>
      <label class="a-form__wide"><span>说明</span><input name="description" placeholder="给成员看的一句话：放什么、谁能传、注意什么" />
        <span class="a-hint">会显示在成员的上传对话框里，帮他们知道该传到哪。</span></label>
      <label><span>可见性</span><select name="visibility"><option value="members">成员可见</option><option value="public">公开</option></select></label>
      <label><span>总容量</span><span class="a-unit"><input name="quota_gb" type="number" min="0" step="0.1" placeholder="0 = 未获取" inputmode="decimal" /><em>GB</em></span>
        <span class="a-hint">0 表示不显示；点「刷新容量」可从存储自动读取</span></label>
      <label><span>单文件上限</span><span class="a-unit"><input name="max_file_gb" type="number" min="0" step="0.1" placeholder="0 = 跟随默认" inputmode="decimal" /><em>GB</em></span>
        <span class="a-hint">0 用默认（照片 250MB / 视频 10GB）；填了就按这个存储自己的上限</span></label>
      <label class="a-form__check"><input type="checkbox" name="allow_upload" checked /><span>允许成员上传</span></label>
      <label class="a-form__check"><input type="checkbox" name="enabled" checked /><span>启用</span></label>
      <label class="a-form__wide"><span>前台可操作区</span>
        <div class="a-pick" data-public-box>
          <p class="a-hint" data-public-empty>没有限定：所有目录都能在前台看到（绿点）。</p>
          <ul class="a-pick__chips" data-public-chips></ul>
          <div class="a-pick__row">
            <button class="a-btn a-btn--tiny" type="button" data-public-open>选择目录</button>
            <span class="a-hint">挑了目录就只显示这些；不挑等于全部。可选。</span>
          </div>
          <input type="hidden" name="public" data-public-input value="" />
        </div>
      </label>
      <div class="a-form__actions">
        <button class="a-btn a-btn--primary" type="submit" data-drive-submit>添加存储</button>
        <button class="a-btn" type="button" data-drive-cancel hidden>取消</button>
      </div>
    </div>
  </form>
  <div data-drive-fields></div>

  <dialog class="a-dialog" data-drive-dialog>
    <div class="a-dialog__head"><strong data-dialog-title>选择目录</strong><button class="a-btn a-btn--tiny" type="button" data-dialog-close>关闭</button></div>
    <div class="a-pick__bar">
      <button class="a-btn a-btn--tiny" type="button" data-pick-up>← 上一级</button>
      <code data-pick-path>/</code>
      <button class="a-btn a-btn--tiny" type="button" data-pick-hide-here hidden>隐藏此目录</button>
      <button class="a-btn a-btn--tiny" type="button" data-pick-public-here hidden>加入前台</button>
    </div>
    <p class="a-legend"><i class="a-dot is-on" aria-hidden="true"></i>前台可操作<i class="a-dot" aria-hidden="true"></i>前台不可操作</p>
    <div class="a-pick__list" data-pick-list></div>
    <p class="a-hint" data-pick-note></p>
  </dialog>

  <dialog class="a-dialog" data-dialog>
    <form method="dialog" data-dialog-form>
      <div class="a-dialog__head"><strong data-dialog-title>提示</strong><button class="a-btn a-btn--tiny" type="button" data-dialog-close>关闭</button></div>
      <div class="a-dialog__body" data-dialog-body></div>
      <p class="a-note a-note--bad" data-dialog-error hidden></p>
      <div class="a-dialog__foot">
        <button class="a-btn" type="button" data-dialog-cancel>取消</button>
        <button class="a-btn a-btn--primary" type="button" data-dialog-ok hidden>确定</button>
      </div>
    </form>
  </dialog>

  <div class="a-scroll" data-region><table class="a-table">
    <thead><tr><th>名称</th><th>挂载</th><th>驱动</th><th>根</th><th>说明</th><th>容量</th><th>单文件</th><th>允许上传</th><th>状态</th><th>可见</th><th>隐藏</th><th>前台</th><th></th></tr></thead>
    <tbody>${rows || `<tr><td colspan="13" class="a-empty">还没有存储。</td></tr>`}</tbody>
  </table></div>
  <script type="application/json" id="drives-data">${JSON.stringify(drivesData).replace(/</g, "\\u003c")}</script>
  <script type="application/json" id="drive-specs">${JSON.stringify(driveFieldSpecs()).replace(/</g, "\\u003c")}</script>`;

  return layout({ site, user, section: "storages", title: "存储", body });
}

/* ---------- 成员 ---------- */

const roleLabel = { owner: "超级管理员", admin: "管理员", user: "成员" };
const rankOf = (row) => (row.role === "owner" ? 3 : row.role === "admin" ? 2 : 1);

export function adminUsersPage({ site, user, users, total = null }) {
  const me = rankOf(user);
  const rows = users
    .map((row) => {
      const rank = rankOf(row);
      const self = row.id === user.id;
      const canTouch = !self && rank <= me && (me >= 3 || rank < 2);
      const roleCell = canTouch
        ? `<select data-role="${row.id}" class="a-select">
          <option value="user"${row.role === "user" ? " selected" : ""}>成员</option>
          <option value="admin"${row.role === "admin" ? " selected" : ""}>管理员</option>
        </select>`
        : `<span class="a-tag${rank === 3 ? " a-tag--ok" : ""}">${e(roleLabel[row.role] || row.role)}</span>`;
      return `<tr>
      <td><div class="a-member"><span class="a-ava">${avatarTag(row, "a-ava__img", "a-ava__text")}</span><div class="a-member__text"><strong>${e(displayName(row))}</strong><small class="a-mono">QQ ${e(row.qq || "未绑定")}</small></div></div></td>
      <td data-label="备注">${e(row.note || "—")}</td>
      <td data-label="角色">${e(roleLabel[row.role] || row.role)}</td>
      <td data-label="文件" class="a-num">${row.files ?? 0}</td>
      <td data-label="占用" class="a-num">${fmtSize(row.bytes || 0)}</td>
      <td data-label="状态">${row.status === "active" ? '<span class="a-tag a-tag--ok">正常</span>' : '<span class="a-tag">停用</span>'}</td>
      <td data-label="最近登录" class="a-mono">${row.last_login_at ? e(String(row.last_login_at).slice(0, 16).replace("T", " ")) : "—"}</td>
      <td><div class="a-actions__row">
        ${roleCell}
        <button class="a-btn a-btn--tiny" type="button" data-toggle-user="${row.id}" data-status="${row.status}"${
          canTouch ? "" : " disabled"
        }>${row.status === "active" ? "停用" : "启用"}</button>
        <button class="a-btn a-btn--tiny a-btn--danger" type="button" data-remove-user="${row.id}"${
          canTouch ? "" : " disabled"
        }>移除</button>
      </div></td>
    </tr>`;
    })
    .join("");

  const body = `
  <form class="a-form" data-add-user data-region>
    <div class="a-form__grid">
      <label><span>QQ 号</span><input name="qq" required pattern="\\d{5,12}" inputmode="numeric" placeholder="1692138502" /></label>
      <label><span>备注</span><input name="note" placeholder="高一 3 班 / 摄影社" /></label>
      ${
        me >= 3
          ? `<label><span>角色</span><select name="role" class="a-select"><option value="user">成员</option><option value="admin">管理员</option></select></label>`
          : ""
      }
      <div class="a-form__actions"><button class="a-btn a-btn--primary" type="submit">添加成员</button></div>
    </div>
  </form>
  <p class="a-hint">只填 QQ 号就能加人；昵称与头像等他第一次登录时从 Campux 同步，没加进来的 QQ 登录会被拒绝。</p>
  <div class="a-scroll" data-region><table class="a-table">
    <thead><tr><th>成员</th><th>备注</th><th>角色</th><th>文件</th><th>占用</th><th>状态</th><th>最近登录</th><th></th></tr></thead>
    <tbody>${rows || `<tr><td colspan="6" class="a-empty">还没有成员。</td></tr>`}</tbody>
  </table></div>`;

  return layout({ site, user, section: "users", title: "成员", body });
}

/* ---------- 设置 ---------- */

export function adminSettingsPage({ site, user, settings, counters }) {
  const body = `
  <p class="a-hint">站点统计：${counters.total.n || 0} 项内容 · ${fmtSize(counters.total.bytes)} · ${counters.users.n || 0} 位成员 · ${
    counters.shares.n || 0
  } 个分享</p>
  <form class="a-form" data-settings data-region>
    <div class="a-form__grid">
      <label><span>站点标题</span><input name="site.title" value="${e(site.title || "")}" /></label>
      <label><span>介绍</span><input name="site.intro" value="${e(site.intro || "")}" /></label>
      <label><span>用户上传总文件夹</span><input name="upload.root" value="${e(settings.uploadRoot || "")}" placeholder="用户上传" /></label>

        <label><span>备案号</span><input name="site.icp" value="${e(settings["site.icp"] || "")}" placeholder="桂ICP备2020008331号-1" /></label>
      <label><span>管理员 QQ</span><input name="admin.qq" value="${e(settings.adminQQ || "")}" /></label>
      <label><span>OAuth 站点</span><input name="oauth.issuer" value="${e(settings.issuer || "")}" /></label>
      <label><span>Client ID</span><input name="oauth.client_id" value="${e(settings.clientId || "")}" /></label>
      <label><span>Client Secret</span><input name="oauth.client_secret" type="password" value="${e(settings.clientSecret || "")}" /></label>
      <div class="a-form__actions"><button class="a-btn a-btn--primary" type="submit">保存设置</button></div>
    </div>
  </form>
  <p class="a-hint">OAuth 凭据也可以由集群 Secret 注入；这里改过就以数据库里的为准。回调地址固定为 <code>https://xmt.idoknow.top/memories/oauth/callback</code>。</p>`;

  return layout({ site, user, section: "settings", title: "设置", body });
}
