'use client';

import { useEffect, useMemo, useState } from 'react';

function fmt(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', { hour12: false });
}

function noticeClass(message) {
  if (!message) return 'notice';
  return /失败|错误|超时|失效|退出|异常|不存在/.test(message) ? 'notice error' : 'notice';
}

function Button({ children, tone = 'default', className = '', ...props }) {
  return (
    <button
      className={`actionButton actionButton-${tone}${className ? ` ${className}` : ''}`}
      {...props}
    >
      {children}
    </button>
  );
}

function StatusPill({ children, tone = 'default' }) {
  return <span className={`statusPill tone-${tone}`}>{children}</span>;
}

function PanelHeader({ eyebrow, title, desc, actions }) {
  return (
    <div className="panelHeader">
      <div>
        {eyebrow ? <p className="panelEyebrow">{eyebrow}</p> : null}
        <h2>{title}</h2>
        {desc ? <p className="panelDesc">{desc}</p> : null}
      </div>
      {actions ? <div className="panelHeaderActions">{actions}</div> : null}
    </div>
  );
}

function MetricCard({ label, value, hint, tone = 'default' }) {
  return (
    <div className={`metricCard tone-${tone}`}>
      <span className="metricLabel">{label}</span>
      <strong className="metricValue">{value}</strong>
      <small className="metricHint">{hint}</small>
    </div>
  );
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `请求失败：${res.status}`);
  }
  return data;
}

function accountTone(status) {
  if (status === 'active') return 'success';
  if (status === 'error') return 'danger';
  return 'default';
}

function accountLabel(status) {
  if (status === 'active') return '可用';
  if (status === 'error') return '失效';
  return status || '未知';
}

export default function Home() {
  const [accounts, setAccounts] = useState([]);
  const [scheduler, setScheduler] = useState(null);
  const [workspace, setWorkspace] = useState({ openCount: 0, accounts: [] });
  const [settings, setSettings] = useState({
    restoreWorkspacesOnLaunch: true,
    autoSyncCookies: true,
  });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [sourceName, setSourceName] = useState('cookies.json');
  const [cookieText, setCookieText] = useState('');
  const [isElectron, setIsElectron] = useState(false);

  const activeAccounts = useMemo(() => accounts.filter((item) => item.status === 'active'), [accounts]);
  const errorAccounts = useMemo(() => accounts.filter((item) => item.status === 'error'), [accounts]);

  async function loadAccounts() {
    const data = await api('/api/accounts');
    setAccounts(data.accounts || []);
    setScheduler(data.scheduler || null);
  }

  async function loadSettings() {
    const data = await api('/api/settings');
    setSettings(data.settings || {
      restoreWorkspacesOnLaunch: true,
      autoSyncCookies: true,
    });
  }

  async function loadWorkspaceSummary() {
    if (!window.doubaoDesktop?.isElectron) {
      setWorkspace({ openCount: 0, accounts: [] });
      return;
    }
    const data = await window.doubaoDesktop.getWorkspaceSummary();
    setWorkspace(data || { openCount: 0, accounts: [] });
  }

  useEffect(() => {
    setIsElectron(Boolean(window.doubaoDesktop?.isElectron));
    loadAccounts().catch((error) => setMessage(error.message));
    loadSettings().catch(() => {});
    loadWorkspaceSummary().catch(() => {});

    const timer = setInterval(() => {
      loadAccounts().catch(() => {});
      loadWorkspaceSummary().catch(() => {});
    }, 30000);

    return () => clearInterval(timer);
  }, []);

  async function runAction(fn, successMessage = '') {
    setLoading(true);
    setMessage('');
    try {
      const result = await fn();
      if (successMessage) setMessage(successMessage);
      await loadAccounts();
      await loadSettings().catch(() => {});
      await loadWorkspaceSummary().catch(() => {});
      return result;
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function importManual() {
    if (!cookieText.trim()) {
      setMessage('请先选择或粘贴 Cookie JSON。');
      return;
    }
    await runAction(
      () => api('/api/accounts', { method: 'POST', body: JSON.stringify({ cookiesText: cookieText, sourceName }) }),
      'Cookie 已导入本地账号池，同豆包号会自动覆盖旧记录。',
    );
  }

  async function importTest() {
    await runAction(() => api('/api/accounts/import-test', { method: 'POST' }), '已导入 doubao-test.json。');
  }

  async function checkAllCookies() {
    await runAction(async () => {
      const result = await api('/api/accounts/check', { method: 'POST', body: JSON.stringify({}) });
      setMessage(`Cookie 状态检测完成：成功 ${result.success} 个，失败 ${result.failed} 个。`);
      return result;
    });
  }

  async function runSchedulerNow() {
    await runAction(
      () => api('/api/scheduler/run', { method: 'POST', body: JSON.stringify({}) }),
      '已立即执行一轮“踢掉非本机设备”。',
    );
  }

  async function refreshAccount(accountId) {
    await runAction(
      () => api(`/api/accounts/${accountId}/refresh`, { method: 'POST', body: JSON.stringify({}) }),
      '账号资料与设备列表已刷新。',
    );
  }

  async function checkAccount(accountId) {
    await runAction(
      () => api(`/api/accounts/${accountId}/check`, { method: 'POST', body: JSON.stringify({}) }),
      '该账号 Cookie 已重新检测。',
    );
  }

  async function kickAccount(accountId) {
    await runAction(
      () => api(`/api/accounts/${accountId}/kick`, { method: 'POST', body: JSON.stringify({}) }),
      '已尝试踢掉该账号下的非本机设备。',
    );
  }

  async function openWorkspace(accountId) {
    if (!window.doubaoDesktop?.isElectron) {
      setMessage('“打开工作区”仅在 Electron 桌面端可用。');
      return;
    }
    await runAction(
      () => window.doubaoDesktop.openWorkspace(accountId),
      '账号工作区已打开。',
    );
  }

  async function openAllActive() {
    if (!window.doubaoDesktop?.isElectron) {
      setMessage('“打开全部可用账号”仅在 Electron 桌面端可用。');
      return;
    }
    await runAction(
      () => window.doubaoDesktop.openAllWorkspaces(activeAccounts.map((item) => item.id)),
      `已尝试打开 ${activeAccounts.length} 个可用账号工作区。`,
    );
  }

  async function clearCache() {
    if (!window.doubaoDesktop?.isElectron) {
      setMessage('“清理缓存”仅在 Electron 桌面端可用。');
      return;
    }
    await runAction(
      () => window.doubaoDesktop.clearCache(),
      'Electron 工作区缓存已清理，账号 Cookie 不会被删除。',
    );
  }

  async function updateSetting(key, value) {
    await runAction(
      async () => {
        const result = await api('/api/settings', {
          method: 'PATCH',
          body: JSON.stringify({ [key]: value }),
        });
        setSettings(result.settings);
        return result;
      },
      '桌面端设置已保存。',
    );
  }

  function onFile(file) {
    if (!file) return;
    setSourceName(file.name);
    const reader = new FileReader();
    reader.onload = () => setCookieText(String(reader.result || ''));
    reader.onerror = () => setMessage('读取文件失败。');
    reader.readAsText(file, 'utf-8');
  }

  return (
    <main className="dashboardShell">
      <section className="heroBlock">
        <div className="heroContent">
          <p className="heroEyebrow">创作罐头风格 · 单平台 · Electron 工作台</p>
          <h1>豆包账号管理台</h1>
          <p className="heroLead">
            只做两件事：管理本地 SQLite 里的豆包账号 Cookie，并在 Electron 中按账号隔离打开多个工作区窗口。
            每个工作区支持多个 Tab，同账号共享同一隔离会话；后台每 2 分钟自动踢掉非本机设备，并把浏览过程中更新过的 Cookie 回写到本地。
          </p>

          <div className="heroActions">
            <Button tone="primary" disabled={loading || !activeAccounts.length} onClick={openAllActive}>打开全部可用账号</Button>
            <Button tone="secondary" disabled={loading || !accounts.length} onClick={checkAllCookies}>检测全部 Cookie</Button>
            <Button tone="neutral" disabled={loading || !accounts.length} onClick={runSchedulerNow}>立即踢设备</Button>
            <Button tone="neutral" disabled={loading} onClick={importTest}>导入测试 Cookie</Button>
          </div>
        </div>

        <div className="heroMetrics">
          <MetricCard label="账号总数" value={accounts.length} hint="全部保存在本地 SQLite" tone="primary" />
          <MetricCard label="可用账号" value={activeAccounts.length} hint="可直接打开 Electron 工作区" tone="success" />
          <MetricCard label="失效账号" value={errorAccounts.length} hint="建议重新导入最新 Cookie" tone="danger" />
          <MetricCard label="已开窗口" value={workspace.openCount || 0} hint={isElectron ? '当前桌面端工作区数量' : '浏览器模式下不显示'} tone="warning" />
        </div>
      </section>

      {message ? <div className={noticeClass(message)}>{message}</div> : null}

      <section className="topGrid creatorTopGrid">
        <section className="panel">
          <PanelHeader
            eyebrow="账号池"
            title="本地账号管理"
            desc="这里是整个软件的核心：导入 Cookie、检测状态、刷新账号资料，并按账号打开隔离工作区。"
            actions={<StatusPill tone={isElectron ? 'success' : 'warning'}>{isElectron ? 'Electron 桌面端' : '浏览器预览模式'}</StatusPill>}
          />

          <div className="accountPoolList">
            {accounts.length ? accounts.map((account) => (
              <article className="accountPoolItem accountManagerCard" key={account.id}>
                <div className="accountPoolTop">
                  <div>
                    <strong>{account.name || account.doubaoId}</strong>
                    <p className="monoLine">豆包号 / User ID：{account.doubaoId}</p>
                    {account.status === 'error' && account.lastError ? (
                      <p className="accountPoolErrorText">{account.lastError}</p>
                    ) : null}
                  </div>
                  <StatusPill tone={accountTone(account.status)}>{accountLabel(account.status)}</StatusPill>
                </div>

                <div className="accountPoolMeta compactAccountMeta">
                  <span>
                    <label>Cookie</label>
                    <b>{account.cookieCount || 0} 个</b>
                  </span>
                  <span>
                    <label>远端设备</label>
                    <b>{account.remoteActiveCount || 0} 台</b>
                  </span>
                  <span>
                    <label>账号同步</label>
                    <b>{fmt(account.lastAccountSync)}</b>
                  </span>
                  <span>
                    <label>设备同步</label>
                    <b>{fmt(account.lastDeviceSync)}</b>
                  </span>
                </div>

                <div className="accountInlineActions compactAccountActions">
                  <Button tone="primary" disabled={loading || account.status !== 'active'} onClick={() => openWorkspace(account.id)}>打开工作区</Button>
                  <Button tone="secondary" disabled={loading} onClick={() => checkAccount(account.id)}>检测 Cookie</Button>
                  <Button tone="neutral" disabled={loading} onClick={() => refreshAccount(account.id)}>刷新资料</Button>
                  <Button tone="warning" disabled={loading} onClick={() => kickAccount(account.id)}>踢掉其他设备</Button>
                </div>
              </article>
            )) : <div className="emptyBlock">还没有账号，请先导入 Cookie。</div>}
          </div>
        </section>

        <aside className="sideColumn">
          <section className="panel compactImportPanel">
            <PanelHeader
              eyebrow="Cookie 导入"
              title="补充账号"
              desc="支持浏览器导出的 Cookie JSON。导入后自动识别豆包号，同账号只保留一份。"
            />

            <div className="compactImportToolbar">
              <Button tone="neutral" className="compactImportQuickButton" disabled={loading} onClick={importTest}>导入 doubao-test.json</Button>
            </div>

            <div className="compactImportBody">
              <label className="uploadDropzone compactDropzone">
                <input type="file" accept=".json,application/json" onChange={(event) => onFile(event.target.files?.[0])} />
                <span className="uploadTitle">选择 Cookie JSON</span>
                <small className="uploadHint">当前来源：{sourceName || '未选择文件'}</small>
              </label>

              <div className="editorPane compactEditorPane">
                <label htmlFor="cookie-json">粘贴 Cookie JSON</label>
                <textarea
                  id="cookie-json"
                  value={cookieText}
                  onChange={(event) => setCookieText(event.target.value)}
                  placeholder="支持浏览器导出的 cookie 数组，或 { cookies: [...] } 结构。"
                />
              </div>
            </div>

            <div className="importConfirmPanel compactConfirmPanel">
              <div className="importConfirmText">
                <span className="importConfirmLabel">确认导入</span>
                <strong>{cookieText.trim() ? '已检测到可导入内容' : '等待选择文件或粘贴 JSON'}</strong>
                <p>导入成功后即可加入账号池，并可直接打开 Electron 隔离工作区。</p>
              </div>
              <div className="importConfirmActions">
                <Button tone="primary" disabled={loading || !cookieText.trim()} onClick={importManual}>确认导入 Cookie</Button>
                <Button tone="neutral" disabled={loading} onClick={() => { setCookieText(''); setSourceName('cookies.json'); }}>清空输入</Button>
              </div>
            </div>
          </section>

          <section className="panel">
            <PanelHeader
              eyebrow="设置"
              title="本机后台行为"
              desc="这个工具不做大而全的运营系统，只保留最有意义的本地动作：自动踢设备、隔离会话、缓存清理、恢复工作区。"
            />

            <div className="previewStats settingsGrid">
              <span>
                <label>自动踢设备</label>
                <b>每 {(scheduler?.intervalMs || 0) / 60000 || 2} 分钟</b>
              </span>
              <span>
                <label>调度状态</label>
                <b>{scheduler?.running ? '执行中' : scheduler?.started ? '已启动' : '未启动'}</b>
              </span>
              <span>
                <label>最近执行</label>
                <b>{fmt(scheduler?.lastFinishedAt)}</b>
              </span>
              <span>
                <label>本地存储</label>
                <b>SQLite</b>
              </span>
            </div>

            <div className="settingsToggleList">
              <label className="settingsToggle">
                <input
                  type="checkbox"
                  checked={settings.restoreWorkspacesOnLaunch}
                  onChange={(event) => updateSetting('restoreWorkspacesOnLaunch', event.target.checked)}
                  disabled={loading}
                />
                <span>
                  <strong>启动时恢复上次打开的工作区</strong>
                  <small>重启 Electron 后自动恢复上次已开的账号窗口和 Tab。</small>
                </span>
              </label>

              <label className="settingsToggle">
                <input
                  type="checkbox"
                  checked={settings.autoSyncCookies}
                  onChange={(event) => updateSetting('autoSyncCookies', event.target.checked)}
                  disabled={loading}
                />
                <span>
                  <strong>自动回写工作区最新 Cookie</strong>
                  <small>浏览过程中若豆包更新 Cookie，会自动同步回本地 SQLite。</small>
                </span>
              </label>
            </div>

            <div className="composerActionsBar">
              <Button tone="neutral" disabled={loading || !accounts.length} onClick={runSchedulerNow}>立刻执行踢设备</Button>
              <Button tone="danger" disabled={loading || !isElectron} onClick={clearCache}>清理 Electron 缓存</Button>
            </div>
          </section>

          <section className="panel">
            <PanelHeader
              eyebrow="工作区"
              title="多账号同时打开"
              desc="同一时刻可打开多个账号窗口；每个窗口内部再按 Tab 管理“AI 创作 / 账号设置 / 设备管理 / 自定义标签”。"
            />

            <div className="distributionList">
              {workspace.accounts?.length ? workspace.accounts.map((item) => (
                <div className="distributionRow" key={item.accountId}>
                  <div>
                    <strong>{item.name}</strong>
                    <small>豆包号：{item.doubaoId || '-'}</small>
                  </div>
                  <StatusPill tone="success">已打开</StatusPill>
                </div>
              )) : <div className="emptyBlock compactEmpty">当前还没有打开任何账号工作区</div>}
            </div>
          </section>
        </aside>
      </section>
    </main>
  );
}
