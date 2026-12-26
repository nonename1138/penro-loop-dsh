/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
/** Penro Loop for DSH. Wire format based on Nicholas023's Apache-2.0 adapter. */
window.__ModuleLoader__.load({
  id: 'penro-loop',
  factory(require) {
    const { createElement: h, Fragment, useState, useEffect, useSyncExternalStore, useRef, useId } = require('react');
    const PACKAGE = 'penro-loop';
    const NS = 'penro.dashboard';
    const PRESETS = ['latest', 'paper-v1', 'experimental'];
    // Keep both dictionaries together so each new control has two localized labels.
    const copy = {
      brand: ['Penro Loop', 'Penro Loop'],
      overview: ['概览', 'Overview'], records: ['记录', 'Activity'], archive: ['档案', 'Archive'], diagnostics: ['诊断', 'Health'],
      ready: ['运行正常', 'Active'], busy: ['正在处理', 'Working'], frozen: ['已冻结', 'Frozen'],
      pending: ['等待同步', 'Sync pending'], problem: ['需要检查', 'Check status'], offline: ['连接中断', 'Disconnected'],
      loading: ['正在读取…', 'Loading…'], retry: ['重试', 'Retry'], refresh: ['刷新', 'Refresh'],
      failed: ['操作失败', 'Operation failed'], invalid: ['返回的数据与请求不符', 'Unexpected response'],
      noData: ['暂未收到用量数据', 'Waiting for usage data'], unavailable: ['服务暂不可用', 'Service unavailable'],
      show: ['展开面板', 'Show panel'], hide: ['收起面板', 'Hide panel'],
      freeze: ['冻结', 'Freeze'], resume: ['恢复运行', 'Resume'],
      frozenHint: ['已暂停新的提醒、转存和摘要。已有摘要继续有效，DSH 仍可压缩。', 'New notices, offloads and edits are paused. Existing summaries remain active. DSH can still compact.'],
      pendingHint: ['有一项编辑正在等待 DSH 确认。请勿重复提交。', 'An edit is awaiting confirmation from DSH. Please avoid resubmitting.'],
      busyHint: ['当前操作结束后可切换策略。', 'Switch policies when the current operation ends.'],
      panelHint: ['在会话面板中查看记录和原文。', 'See the Session panel for activity and originals.'],
      preset: ['会话策略', 'Session policy'], latest: ['日常', 'Latest'], 'paper-v1': ['论文版', 'Paper v1'], experimental: ['实验', 'Experimental'],
      'latest.hint': ['按缓存成本和剩余空间判断何时整理。', 'Weighs cache costs and remaining space before suggesting cleanup.'],
      'paper-v1.hint': ['沿用论文中的固定规则，保守系数为 1，工作阈值倍数为 2。', 'Original paper rules. Caution is fixed at 1 and the active-work multiplier at 2.'],
      'paper-v1.lambda': ['论文版固定为 1。此处填写的值只影响日常和实验策略。', 'Paper v1 always uses 1. This field only affects Latest and Experimental.'],
      'paper-v1.activeWorkHysteresis': ['论文版固定为 2。此处填写的值只影响日常和实验策略。', 'Paper v1 always uses 2. This field only affects Latest and Experimental.'],
      'experimental.hint': ['试用尾部更正、回查反馈衰减和跨压缩跟踪。', 'Tests tail corrections, fading retrieval feedback and tracking across compactions.'],
      presetHint: ['切换后保留对话，重新学习用量规律。', 'Switching keeps the conversation and resets learned estimates.'],
      window: ['上下文占用', 'Context usage'], input: ['最近一次输入', 'Last input'], logical: ['未整理时估算输入', 'Estimated uncompressed input'], peak: ['输入峰值', 'Peak input'],
      saved: ['已释放', 'Reclaimed'], cache: ['缓存命中', 'Cache hits'], requests: ['模型请求', 'Requests'],
      compactions: ['压缩', 'Compactions'], offloads: ['转存', 'Offloads'], recoveries: ['回查', 'Retrievals'],
      local: ['Penro 压缩', 'Penro edits'], native: ['DSH 压缩', 'DSH compactions'],
      offloadSaved: ['转存释放', 'From offloads'], compactSaved: ['压缩释放', 'From edits'],
      reclaimHint: ['累计释放的 Token 不等于账单节省量。', 'Reclaimed tokens measure freed space. Billing depends on actual usage.'],
      cacheReceipts: ['报告缓存的请求 / 有用量回执的请求', 'Requests reporting cache / usage receipts'],
      cacheDenominator: ['命中率分母（已观测输入 Token）', 'Hit-rate denominator (observed input tokens)'],
      partialCache: ['部分回执', 'partial coverage'],
      usage: ['用量明细', 'Usage details'], uncachedInput: ['未命中缓存的输入', 'Uncached input'], cachedInput: ['缓存读取', 'Cache reads'], cacheWrite: ['缓存写入', 'Cache writes'], output: ['模型输出', 'Output'],
      reported: ['服务商上报费用', 'Reported cost'], estimate: ['估算费用', 'Estimated cost'], baseline: ['未整理时估算费用', 'Estimated baseline'], savings: ['预计节省', 'Est. savings'],
      'pricing.custom': ['自定义单价', 'Custom rates'], 'pricing.model': ['模型配置单价', 'Configured model rates'], 'pricing.reference': ['内置参考单价', 'Built-in reference rates'],
      pricingHint: ['节省金额按少发的 Token 乘以缓存读取单价估算。实际费用以服务商账单为准。', 'Estimated savings multiply avoided tokens by the cache read rate. See your provider’s bill for actual charges.'],
      ratesUnknown: ['缺少可用的模型单价，仅显示 Token 用量。', 'No known rates for this model. Only token usage is shown.'],
      summary: ['摘要', 'Summary'], append: ['生成摘要', 'New summary'], fold: ['合并摘要', 'Merged summaries'], delete: ['移出上下文', 'Removed from context'],
      group: ['内容分组', 'Message group'], offload: ['转存文本', 'Offloaded text'], removed: ['移出', 'Removed'], added: ['写入', 'Added'],
      recent: ['仅展示宿主返回的近期记录。历史内容可在档案中回查。', 'Recent activity from the host. Browse the archive for older content.'],
      empty: ['暂无记录', 'No activity yet'], more: ['显示更多', 'Show more'],
      groups: ['当前分组', 'Groups'], versions: ['历史版本', 'Versions'],
      'groups.search': ['搜索分组或原文', 'Find group or source'], 'versions.search': ['搜索版本编号', 'Find version ID'],
      'version.search': ['搜索本版内容', 'Find in this version'], 'offloads.search': ['搜索文件名或正文', 'Find name or text'],
      search: ['搜索', 'Search'], clear: ['清除', 'Clear'], noResults: ['没有匹配的内容', 'No matches'],
      noArchive: ['此处还没有可查看的内容', 'No items here yet'],
      privacy: ['仅查看本会话的本地档案。原文不会自动发给模型。', 'Only this session’s local archive is shown. Viewing text does not send it to the model.'],
      previous: ['上一页', 'Previous'], next: ['下一页', 'Next'], back: ['返回', 'Back'], sources: ['原始来源', 'Sources'],
      currentVersion: ['当前版本', 'Current'], originals: ['原文', 'Original'], entries: ['条目', 'Entries'],
      activeGroup: ['当前上下文', 'In context'], user: ['用户', 'User'], assistant: ['助手', 'Assistant'], tool: ['工具', 'Tool'], system: ['系统', 'System'],
      copy: ['复制本页', 'Copy page'], copied: ['已复制', 'Copied'], copyError: ['未能复制，请手动选取文本。', 'Could not copy. Select the text manually.'],
      moreSources: ['更多来源', 'More sources'], earlierSources: ['前一组来源', 'Earlier sources'],
      status: ['运行状态', 'Status'], updated: ['状态更新于', 'Updated'], model: ['当前模型', 'Model'],
      misses: ['档案回查未命中', 'Archive misses'], rereads: ['转存回读', 'Offload rereads'],
      effective: ['当前策略参数', 'Active policy parameters'], tau: ['复用间隔估值 τ', 'Estimated reuse interval τ'],
      offloadQ: ['预计回读概率', 'Reread probability'], activeRent: ['保留成本', 'Retention cost'],
      ewmaCompactOut: ['压缩输出均值', 'Smoothed output'], ewmaSummaryRatio: ['摘要占比均值', 'Smoothed summary ratio'], carrySteps: ['预计保留步数', 'Carry steps'],
      diagnosticHint: ['Penro 提醒当前模型整理，DSH 保留超限保护和手动压缩。', 'Penro guides the current model. DSH keeps overflow recovery and manual compaction.'],
      appearance: ['本机显示', 'Local display'], showStatusBar: ['输入框下方显示状态', 'Show status below the composer'],
      showCost: ['显示费用和节省估算', 'Show cost and savings estimates'], localOnly: ['此设备无法保存显示偏好，刷新后会恢复默认值。', 'Display preferences will reset on reload because local storage is unavailable.'],
      defaults: ['默认策略', 'Default policy'], defaultPreset: ['默认会话策略', 'Default session policy'], settingsHint: ['保存后从下一步开始生效。已单独指定策略的会话继续使用自己的选择。', 'Changes apply from the next step. A session’s own policy takes precedence.'],
      lightModel: ['轻量模型选项', 'Light model tuning'], 'lightModel.hint': ['默认把保守系数调至 2 并加强事实核对。手动设置优先。', 'Defaults to caution 2 and stricter fact checking. Explicit settings take priority.'],
      fidelityContract: ['加强事实核对', 'Preserve exact facts'], 'fidelityContract.hint': ['提醒模型保留准确数字、约束、来源和未解决的问题。', 'Remind the model to keep exact values, constraints, sources and unresolved questions.'],
      offloadEnabled: ['转存较长的工具输出', 'Offload long tool results'], 'offload.hint': ['将较大的工具输出保存在本地，按需回读。默认开启。', 'Store large tool results locally for later retrieval. Enabled by default.'],
      lambda: ['保守系数 λ', 'Caution λ'], 'lambda.hint': ['值越大，整理前要求的预期收益越高。', 'Higher values require greater expected savings before cleanup.'],
      activeWorkHysteresis: ['进行中工作的阈值倍数', 'Active-work multiplier'], 'activeWorkHysteresis.hint': ['值越小，越早提醒整理进行中的工作。', 'Lower values suggest cleaning up work in progress sooner.'],
      usableWindow: ['可用窗口上限', 'Usable window limit'], 'usableWindow.hint': ['按 Token 填写。留空时跟随模型和 DSH 的可用空间。', 'Enter tokens, or leave blank to follow model and DSH limits.'],
      prices: ['自定义模型单价', 'Custom model rates'], ratesHint: ['单位为美元 / 百万 Token。填写后，所有模型都按这组单价评估整理成本和估算费用。全部留空时，优先采用模型配置，其次采用内置参考单价。两者都缺失时仅显示用量。', 'USD per million tokens. The rates you enter apply to all models for cleanup decisions and cost estimates. Leave all three blank to use configured model rates, then built-in reference rates. If neither is available, only token usage is shown.'],
      inputPrice: ['普通输入', 'Input'], cachePrice: ['缓存读取', 'Cache read'], outputPrice: ['输出', 'Output'],
      custom: ['高级参数', 'Advanced settings'], auto: ['自动', 'Auto'], on: ['开启', 'On'], off: ['关闭', 'Off'],
      invalidWindow: ['可用窗口必须是正整数。', 'Enter a positive whole number of tokens.'],
      invalidFactor: ['保守系数和阈值倍数必须大于 0。', 'Caution and the active-work multiplier must be positive.'],
      invalidRates: ['请填全三项。缓存单价须大于 0，普通输入不低于缓存单价，输出不低于 0。', 'Enter all three rates. Cache must be positive, input at least cache, and output zero or higher.'],
      save: ['保存更改', 'Save changes'], savedSettings: ['设置已保存', 'Settings saved'], reset: ['恢复默认值', 'Restore defaults'], undo: ['撤销更改', 'Undo changes'],
      unsaved: ['尚未保存', 'Unsaved changes'],
    };
    const dictionary = n => Object.fromEntries(Object.entries(copy).map(([key, pair]) => [key, pair[n]]));
    const dicts = { zh: dictionary(0), en: dictionary(1) };

    // DSH installs these namespace methods on the calling fiber. The host validates wire values.
    const codec = name => ({ mode: 'strict', typeSymbol: `${PACKAGE}#${name}`, create: () => ({ parse: v => v }) });
    function descriptor(method, params, namespace = 'penroDashboard') {
      return {
        id: `${PACKAGE}#${namespace}/${method}`, service: namespace, namespace, method,
        invocation: { kind: 'direct' },
        parameters: Object.entries(params).map(([name, type]) => ({ name, wire: name, source: 'json', codec: codec(type) })),
        result: codec(namespace === 'penroSettings' ? 'settings/Result' : 'dashboard/DashboardResult'),
        ...(method === 'follow' ? { mode: 'stream', cancellation: { parameter: 'signal' } } : {}),
      };
    }
    const sid = { sessionId: 'dashboard/SessionId' };
    const remoteSpec = { package: PACKAGE, descriptors: [
      descriptor('read', sid), descriptor('follow', sid),
      descriptor('control', { ...sid, action: 'dashboard/DashboardControl' }),
      descriptor('browse', { ...sid, request: 'dashboard/DashboardBrowseRequest' }),
      descriptor('get', {}, 'penroSettings'), descriptor('save', { patch: 'settings/Patch' }, 'penroSettings'),
    ] };
    const errorText = e => String(e?.message ?? e).slice(0, 300);
    async function rpc(promise, t) {
      const result = await promise;
      if (!result?.ok) throw result?.error ?? Error(t('unavailable'));
      if (result.value?.ok === false) throw Error(result.value.message || t('failed'));
      if (!result.value || typeof result.value !== 'object') throw Error(t('invalid'));
      return result.value;
    }
    function store(initial) {
      let value = initial;
      const subs = new Set();
      return {
        subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
        getSnapshot: () => value,
        update(patch) { value = { ...value, ...patch }; for (const fn of subs) fn(); },
      };
    }
    const useValue = target => useSyncExternalStore(target.subscribe, target.getSnapshot, target.getSnapshot);

    // One host stream for both entry points. Never persist snapshots or archived text in the browser.
    function sessionClient(id, remote, t) {
      const state = store({ data: null });
      const { update, getSnapshot } = state;
      let refs = 0, life, retryTimer, stream;
      const accept = (data, opening) => {
        if (data?.sessionId !== id || !PRESETS.includes(data.preset)) throw Error(t('invalid'));
        if (!opening && data.revision < getSnapshot().data?.revision) return;
        update({ data, error: null });
      };
      function stop() {
        clearTimeout(retryTimer);
        life?.abort();
        stream?.dispose?.();
        stream = undefined;
      }
      async function follow(signal, delay = 750) {
        try {
          const api = await remote();
          if (signal.aborted) return;
          stream = api.follow(id, signal);
          let opening = true;
          for await (const data of stream) {
            if (signal.aborted) return;
            accept(data, opening);
            opening = false;
            delay = 750;
          }
          if (!signal.aborted) throw Error(t('unavailable'));
        } catch (e) {
          if (signal.aborted) return;
          update({ data: null, error: errorText(e) });
          retryTimer = setTimeout(() => follow(signal, Math.min(30000, delay * 2)), delay);
        }
      }
      function retry() {
        stop();
        life = new AbortController();
        update({ error: null, saving: false, failure: null });
        void follow(life.signal);
      }
      return {
        getSnapshot, retry, stop,
        subscribe(fn) {
          const off = state.subscribe(fn);
          if (++refs === 1) retry();
          return () => {
            off();
            if (--refs === 0) { stop(); update({ data: null }); }
          };
        },
        async control(action) {
          if (!refs || getSnapshot().saving || getSnapshot().error) return;
          const { signal } = life;
          update({ saving: true, failure: null });
          try {
            const api = await remote();
            if (signal.aborted) return;
            const result = await rpc(api.control(id, action), t);
            if (result.ok !== true) throw Error(t('invalid'));
            if (!signal.aborted) {
              const snapshot = await rpc(api.read(id), t);
              if (!signal.aborted) accept(snapshot, false);
            }
          } catch (e) { if (!signal.aborted) update({ failure: errorText(e) }); }
          finally { if (!signal.aborted) update({ saving: false }); }
        },
        async browse(request) {
          const api = await remote();
          const value = await rpc(api.browse(id, request), t);
          const { kind } = request;
          const detail = kind === 'group' || kind === 'offload';
          if (!value.ok || value.kind !== kind || (value.sessionId != null && value.sessionId !== id) ||
              (kind === 'version' && value.commit !== request.commit) ||
              (detail ? value[kind]?.id !== request.id : !Array.isArray(value.items))) throw Error(t('invalid'));
          return value;
        },
      };
    }

    function preferences() {
      const key = 'penro-loop.dashboard.prefs.v1';
      let saved;
      try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* Storage is optional. */ }
      const prefs = store({ showStatusBar: saved?.showStatusBar !== false, showCost: saved?.showCost !== false });
      prefs.change = (name, checked) => {
        const { showStatusBar, showCost } = prefs.getSnapshot();
        const next = { showStatusBar, showCost, [name]: checked };
        try { localStorage.setItem(key, JSON.stringify(next)); prefs.update({ ...next, temporary: false }); }
        catch { prefs.update({ ...next, temporary: true }); }
      };
      return prefs;
    }

    const css = `
      .penro{--ink:var(--dsw-alias-label-primary);--secondary:var(--dsw-alias-label-secondary);--line:var(--dsw-alias-border-l1);--accent:var(--dsw-alias-brand-primary);--base:var(--dsw-alias-bg-base);--raised:var(--dsw-alias-bg-layer-1);--well:var(--dsw-alias-bg-layer-2);--tint:color-mix(in srgb,var(--accent) 9%,transparent);color:var(--ink);font:inherit;font-size:12px;line-height:1.55;text-align:start;font-variant-numeric:tabular-nums;min-width:0;max-width:100%;overflow-wrap:anywhere;container-type:inline-size}
      .penro,.penro *{box-sizing:border-box}
      .penro :is(button,input,select){font:inherit;color:inherit;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;min-width:0;max-width:100%;background:var(--raised);margin:0;padding:5px 8px}
      .penro button{cursor:pointer;line-height:18px;min-height:28px;padding:4px 9px;transition:background 120ms}
      .penro button:disabled,.penro :is(input,select):disabled{opacity:.5;cursor:default}
      .penro button.pn-em{color:var(--accent);border-color:color-mix(in srgb,var(--accent) 35%,transparent);background:var(--tint);font-weight:550}
      .penro button.pn-quiet{border-color:transparent;background:none;color:var(--secondary);padding-inline:5px}
      .penro :is(button,select,input,summary,pre):focus-visible{outline:2px solid var(--accent);outline-offset:1px}
      .penro :is(b,strong){font-weight:580}
      .penro .pn-stack{display:flex;flex-direction:column;gap:9px;min-width:0}
      .penro .pn-row{display:flex;flex-wrap:wrap;align-items:center;gap:5px 8px;min-width:0}
      .penro .pn-row>*{min-width:0}
      .penro .pn-between{justify-content:space-between}
      .penro .pn-sub{color:var(--secondary)}
      .penro .pn-compact{font-size:11.5px}
      .penro .pn-accent{color:var(--accent)}
      .penro .pn-error{color:var(--dsw-alias-state-error-primary)}
      .penro .pn-message{margin:0;padding:8px 10px;border-radius:9px;background:var(--well)}
      .penro .pn-live{display:inline-flex;gap:6px;align-items:center}
      .penro .pn-dot{width:7px;height:7px;background:var(--dsw-alias-state-success-primary);display:inline-block;flex:none;border-radius:100%}
      .penro .pn-dot[data-state=busy]{background:var(--accent)}
      .penro .pn-dot:is([data-state=frozen],[data-state=loading]){background:var(--dsw-alias-state-idle-primary)}
      .penro .pn-dot[data-state=pending]{background:var(--dsw-alias-state-warn-primary)}
      .penro .pn-dot:is([data-state=problem],[data-state=offline]){background:var(--dsw-alias-state-error-primary)}
      .penro .pn-tabs{display:grid;grid-auto-columns:minmax(0,1fr);grid-auto-flow:column;background:var(--well);border-radius:10px;padding:2px;gap:2px}
      .penro .pn-tabs button{padding:4px 1px;border:1px solid transparent;border-radius:8px;background:none;color:var(--secondary);font-size:12px}
      .penro .pn-tabs [aria-selected=true]{background:var(--raised);border-color:var(--line);font-weight:550;color:var(--ink)}
      .penro .pn-tabs [aria-pressed=true]{color:var(--accent);background:var(--tint);font-weight:550}
      .penro .pn-group{border-radius:10px;padding:10px;border:1px solid var(--line);background:var(--raised);min-width:0}
      .penro .pn-bar{height:6px;background:var(--well);border-radius:20px;overflow:hidden}
      .penro .pn-bar>span{display:block;height:100%;background:var(--accent);border-radius:inherit}
      .penro .pn-bar>span[data-warning=true]{background:var(--dsw-alias-state-warn-primary)}
      .penro .pn-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px}
      .penro .pn-big{font-size:18px;font-weight:570;line-height:24px;letter-spacing:-.3px}
      .penro .pn-split{padding-top:9px;border-top:1px solid var(--line)}
      .penro :is(dl,dt,dd){margin:0;min-width:0}
      .penro dl{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px 12px}
      .penro dd{text-align:end;max-width:45cqw}
      .penro dt{color:var(--secondary)}
      .penro details>summary{color:var(--secondary);cursor:pointer;padding:3px 0}
      .penro details[open]>summary{margin-bottom:6px}
      .penro progress{display:block;width:100%;height:5px;accent-color:var(--accent)}
      .penro .pn-entry{display:block;text-align:start;background:none;color:inherit;width:100%;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:9px 3px}
      .penro .pn-entry:last-child{border-bottom:0}
      .penro .pn-clip{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;white-space:normal}
      .penro .pn-entry span+span.pn-clip{margin-top:3px}
      .penro pre{white-space:pre-wrap;word-break:break-word;max-height:42vh;overflow:auto;font:12px/1.58 ui-monospace,monospace;padding:10px;border-radius:8px;background:var(--well);margin:0;user-select:text;overscroll-behavior:contain}
      .penro select{cursor:pointer}
      .penro .pn-search{flex:1 1 108px;min-width:0}
      .penro[data-penro-status]{flex:0 1 460px;width:100%;min-width:72px;color:var(--secondary);font-size:11.5px}
      .penro .pn-strip{display:flex;align-items:center;justify-content:flex-start;gap:6px;width:100%;padding:1px 4px;min-height:22px;border:none;background:none;overflow:hidden;white-space:nowrap;text-align:start}
      .penro .pn-strip span{min-width:0;text-overflow:ellipsis;overflow:hidden}
      .penro .pn-strip svg{flex:none;color:var(--accent)}
      .penro .pn-strip .pn-dot{width:6px;height:6px}
      .penro .pn-quick{padding:5px 3px 8px}
      .penro[data-penro-settings]{font-size:14px;width:100%;max-width:820px;margin-inline:auto;padding:4px 1px 20px}
      .penro .pn-settings{gap:18px}
      .penro .pn-settings h3{font:inherit;font-size:14px;font-weight:600;margin:0 0 8px}
      .penro .pn-rows{border-radius:14px;padding:0 16px;border:1px solid var(--line);background:var(--raised)}
      .penro .pn-option{padding:14px 0;border-bottom:1px solid var(--line);gap:8px 20px;display:flex;align-items:center;flex-wrap:wrap;justify-content:space-between}
      .penro .pn-option:last-child{border-bottom:none}
      .penro .pn-label{min-width:0;flex:1 1 190px}
      .penro .pn-settings .pn-sub{font-size:12.5px;margin-top:3px}
      .penro .pn-settings :is(select,input){width:142px;padding:6px 10px}
      .penro .pn-rates{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:10px;width:100%}
      .penro .pn-rates input{width:100%;display:block;margin-top:5px}
      .penro button.pn-toggle{position:relative;flex:none;width:36px;height:20px;min-height:20px;padding:2px;border:0;border-radius:999px;background:color-mix(in srgb,var(--secondary) 52%,transparent)}
      .penro .pn-toggle[aria-checked=true]{background:var(--accent)}
      .penro .pn-toggle span{display:block;width:16px;height:16px;border-radius:50%;background:var(--base);transition:transform 120ms ease}
      .penro .pn-toggle[aria-checked=true] span{transform:translateX(16px)}
      .penro .pn-save{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;align-items:center}
      .penro .pn-save button{min-height:34px;padding-inline:14px}
      @container (max-width:420px){.penro .pn-extra{display:none}.penro .pn-rates{grid-template-columns:1fr}.penro .pn-settings :is(input,select){width:100%}}
      @container (max-width:275px){.penro .pn-strip .pn-wide{display:none}}
      @container (max-width:210px){.penro .pn-tabs{grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-flow:row}.penro .pn-strip .pn-mid{display:none}}
      @media (hover:hover){.penro button:not(:disabled):not(.pn-toggle):hover{background:var(--tint);color:var(--accent)}}
      @media (pointer:coarse){.penro :is(input,select){font-size:16px}}
      @media (prefers-reduced-motion:reduce){.penro *{transition:none!important}}
    `;

    const n = Number.isFinite;
    const pct = v => n(v) ? `${Number((v * 100).toFixed(1))}%` : '—';
    const number = v => n(v) ? v.toLocaleString(undefined, { maximumFractionDigits: 4 }) : '—';
    const tokens = v => !n(v) ? '—' : v < 1000 ? number(v) : v < 1e6 ? `${+(v / 1000).toFixed(1)}k` : `${+(v / 1e6).toFixed(2)}M`;
    const money = v => n(v) ? '$' + v.toFixed(v && Math.abs(v) < .01 ? 6 : 4) : '—';
    const when = v => v != null && n(new Date(v).getTime()) ? new Date(v).toLocaleString() : '—';
    const div = (classes, ...items) => h('div', { className: classes }, ...items);
    const stack = (...items) => div('pn-stack', ...items);
    const row = (...items) => div('pn-row pn-between', ...items);
    const small = (...text) => h('span', { className: 'pn-sub' }, ...text);
    const bold = (...text) => h('strong', null, ...text);
    const note = text => text && div('pn-message pn-sub', text);
    const alert = error => error && h('div', { className: 'pn-message pn-error', role: 'alert' }, error);
    const action = (label, run, disabled = false, className = '') => h('button', { type: 'button', className, disabled, onClick: run }, label);
    const loading = t => h('progress', { 'aria-label': t('loading') });
    const facts = (t, rows) => h('dl', null, rows.filter(([,value]) => value != null).map(([key, value]) =>
      h(Fragment, { key }, h('dt', null, t(key)), h('dd', null, value))));

    function Mark({ size = 15 }) {
      return h('svg', { viewBox: '3 3 30 28', width: size, height: size, fill: 'currentColor', 'aria-hidden': true },
        h('path', { fillRule: 'evenodd', d: 'M16.2 6.8a2 2 0 0 1 3.5 0l10.2 17.7a2 2 0 0 1-1.7 3H7.8a2 2 0 0 1-1.7-3Z M18 14.5l-5.1 8.8h10.2Z' }));
    }

    function Tabs({ t, items, value, select, label, children }) {
      const id = useId();
      function keyDown(event, index) {
        const length = items.length;
        const next = { ArrowLeft: (index + length - 1) % length, ArrowRight: (index + 1) % length, Home: 0, End: length - 1 }[event.key];
        if (!n(next)) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.parentElement.children[next].focus();
        select(items[next]);
      }
      return stack(h('div', { className: 'pn-tabs', role: 'tablist', 'aria-label': t(label) },
        items.map((key, i) => h('button', { key, type: 'button', role: 'tab', id: id + key, 'aria-selected': value === key,
          'aria-controls': id, tabIndex: value === key ? 0 : -1, onClick: () => select(key), onKeyDown: e => keyDown(e, i) }, t(key)))),
      h('section', { role: 'tabpanel', id, 'aria-labelledby': id + value }, children));
    }

    function health({ data, error }) {
      if (error) return 'offline';
      if (!data) return 'loading';
      return data.problem ? 'problem' : data.frozen ? 'frozen' : data.pending ? 'pending' : data.busy ? 'busy' : 'ready';
    }
    function live(t, state) {
      const level = health(state);
      return h('span', { className: 'pn-live' }, h('i', { className: 'pn-dot', 'data-state': level, 'aria-hidden': true }), t(level));
    }
    const ratio = d => d?.usableWindow > 0 && n(d.input) ? d.input / d.usableWindow : undefined;
    function cacheMetric(t, d) {
      const value = pct(d.cacheHitRate);
      return n(d.cacheObservedRequests) && n(d.requests) && d.cacheObservedRequests < d.requests
        ? value + ' (' + t('partialCache') + ')' : value;
    }
    function dockValues(t, d, showCost) {
      return [
        [t('window'), pct(ratio(d))], [t('saved'), tokens(d.savedTokens)], [t('cache'), cacheMetric(t, d)],
        [t('compactions'), number(d.counters?.localCompactions)], [t('offloads'), number(d.counters?.offloads)],
        ...(showCost && n(d.cost?.savedUsd) ? [[t('savings'), money(d.cost.savedUsd)]] : []),
      ].map(pair => pair.join(' '));
    }
    function Dock({ client, prefs, t }) {
      const state = useValue(client);
      const { data, error } = state;
      const [expanded, setExpanded] = useState(false);
      const values = data ? dockValues(t, data, prefs.showCost) : [];
      const title = [t('brand'), t(health(state)), ...values, error || data?.problem, t('panelHint')].filter(Boolean).join(' · ');
      return h('div', { className: 'penro', 'data-penro-status': health(state) }, h('style', null, css),
        h('button', { type: 'button', className: 'pn-strip', title, 'aria-label': title, 'aria-expanded': expanded,
          onClick: () => setExpanded(!expanded), onKeyDown: e => { if (e.key === 'Escape' && expanded) { e.stopPropagation(); setExpanded(false); } } },
        h(Mark), bold('Penro'), h('i', { className: 'pn-dot', 'data-state': health(state), 'aria-hidden': true }),
        data && !error ? h(Fragment, null,
          h('span', null, data.frozen || data.problem || data.pending ? t(health(state)) : pct(ratio(data))),
          h('span', { className: 'pn-mid' }, values[1]), h('span', { className: 'pn-wide' }, values[2]),
          h('span', { className: 'pn-extra' }, values[3], ' · ', values[4])) : small(t(health(state)))),
        expanded && div('pn-quick', data && div('pn-row', ...[t(data.preset), ...values].map(item => small(item))),
          error ? row(alert(error), action(t('retry'), client.retry)) : small(t('panelHint'))));
    }
    function Status(props) {
      const prefs = useValue(props.preferences);
      return prefs.showStatusBar ? h(Dock, { ...props, key: props.scopeId, prefs }) : null;
    }

    function Overview({ data: d, t, client, locked, showCost }) {
      const c = d.counters || {}, cost = d.cost, fraction = ratio(d);
      const used = d.input;
      return stack(
        div('pn-stack pn-group', row(bold(t('window')), small(n(used) ? `${tokens(used)} / ${tokens(d.usableWindow)}` : t('noData'))),
          n(fraction) && row(h('span', { className: 'pn-big' }, pct(fraction)), small(t('input'))),
          n(fraction) && div('pn-bar', h('span', { style: { width: `${Math.min(100, Math.max(0, fraction * 100))}%` }, 'data-warning': fraction >= 1 })),
          div('pn-grid pn-split', ...[['saved', tokens(d.savedTokens), number(d.savedTokens)], ['cache', cacheMetric(t, d)],
            ['local', number(c.localCompactions)], ['offloads', number(c.offloads)]].map(([key, value, title]) =>
            h('div', { title }, small(t(key)), div('pn-big', value)))),
          h('details', null, h('summary', null, t('usage')),
            stack(facts(t, [['input', number(d.input)], ['logical', number(d.logicalInput)], ['peak', number(d.peakInput)], ['requests', number(d.requests)],
              ['cacheReceipts', n(d.cacheObservedRequests) && n(d.requests) ? d.cacheObservedRequests + ' / ' + d.requests : null],
              ['cacheDenominator', n(d.cacheObservedInput) ? number(d.cacheObservedInput) : null],
              ['compactSaved', number(d.compactionSavedTokens)], ['offloadSaved', number(d.offloadSavedTokens)],
              ...['uncachedInput', 'cachedInput', 'cacheWrite', 'output'].map(key => [key, n(cost?.usage?.[key]) ? number(cost.usage[key]) : null])]),
            small(t('reclaimHint'))))),
        showCost && n(cost?.actualUsd) && div('pn-stack pn-group', facts(t, [[cost.reported ? 'reported' : 'estimate', money(cost.actualUsd)],
          ['baseline', n(cost.baselineUsd) ? money(cost.baselineUsd) : null], ['savings', n(cost.savedUsd) ? money(cost.savedUsd) : null]]),
          cost.pricingSource ? small(t('pricing.' + cost.pricingSource), ' · ', t('pricingHint')) : cost.note && small(cost.note)),
        showCost && cost?.usage && !n(cost.actualUsd) && small(t('ratesUnknown')),
        bold(t('preset')),
        h('div', { role: 'group', 'aria-label': t('preset'), className: 'pn-tabs' }, PRESETS.map(preset => h('button', {
          type: 'button', key: preset, 'aria-pressed': d.preset === preset, disabled: locked || !!d.busy || !!d.pending,
          title: t(preset + '.hint'), onClick: () => { if (preset !== d.preset) void client.control({ action: 'set-preset', preset }); },
        }, t(preset)))), small(t(d.preset + '.hint')), small(t(d.busy ? 'busyHint' : 'presetHint')));
    }
    function Diagnostics({ t, data: d, state }) {
      const c = d.counters || {}, p = d.policy || {};
      return stack(
        facts(t, [['status', live(t, state)], ['model', d.model], ['updated', when(d.updatedAt)], ['requests', number(d.requests)]]),
        div('pn-split', facts(t, ['append', 'fold', 'delete', 'nativeCompactions', 'archiveMisses', 'offloadRereads']
          .map((key, i) => [['append', 'fold', 'delete', 'native', 'misses', 'rereads'][i], number(c[key])]))),
        div('pn-split', bold(t('effective'))),
        facts(t, [['preset', t(d.preset)], ...['tau', 'offloadQ', 'activeRent', 'ewmaCompactOut', 'ewmaSummaryRatio', 'lambda', 'carrySteps', 'hysteresis']
          .filter(key => n(p[key])).map(key => [key === 'hysteresis' ? 'activeWorkHysteresis' : key,
            key === 'offloadQ' || key === 'ewmaSummaryRatio' ? pct(p[key]) : number(p[key])]),
          ['fidelityContract', p.fidelityContract == null ? null : t(p.fidelityContract ? 'on' : 'off')]]),
        note(t('diagnosticHint')));
    }

    function entry(title, meta, text, onClick, key) {
      return h(onClick ? 'button' : 'div', { key, className: 'pn-entry', ...(onClick ? { type: 'button', onClick } : {}) },
        h('span', { className: 'pn-row pn-between' }, bold(title), onClick && h('span', { className: 'pn-accent', 'aria-hidden': true }, '›')),
        meta && small(meta), text && h('span', { className: 'pn-clip', dir: 'auto' }, text));
    }
    function Records({ t, data, client }) {
      const [kind, setKind] = useState('compactions');
      const [limit, setLimit] = useState(8);
      const [record, open] = useState(null);
      if (record) return h(Archive, { t, client, initial: record, leave: () => open(null) });
      const items = data.records?.[kind] || [];
      return stack(h(Tabs, { t, label: 'records', value: kind, select: key => { setKind(key); setLimit(8); }, items: ['compactions', 'offloads', 'recoveries'] },
        !items.length ? note(t('empty')) : stack(div('', ...items.slice(0, limit).map((item, index) => {
          const file = kind === 'offloads' || item.kind === 'offload';
          const id = kind === 'compactions' ? item.summaryId : item.id;
          const label = file ? item.tool || t('offload') : t(item.kind || 'summary');
          const fields = [['removed', item.tokensRemoved], ['added', item.tokensAdded], ['saved', item.savedTokens]];
          const meta = [when(item.at), n(item.tokens) && `${number(item.tokens)} Token`, ...fields.filter(([,v]) => n(v)).map(([key,v]) => t(key) + ' ' + number(v))];
          return entry([label, id || item.id].filter(Boolean).join(' · '), meta.filter(Boolean).join(' · '), item.label || item.preview,
            id && (() => open({ kind: file ? 'offload' : 'group', id })), index);
        })), limit < items.length && action(t('more'), () => setLimit(limit + 8)))), small(t('recent')));
    }

    // Only keep navigation coordinates. Back navigation asks the host for the authorized page again.
    function archiveTarget(request, item) {
      if (request.kind === 'versions') return { kind: 'version', commit: item.commit };
      if (request.kind === 'offloads') return { kind: 'offload', id: item.id };
      return { kind: 'group', id: item.id, ...(request.kind === 'version' ? { commit: request.commit } : {}) };
    }
    function Copy({ text, t }) {
      const [result, setResult] = useState(null);
      async function run() {
        try { await navigator.clipboard.writeText(text); setResult('copied'); }
        catch { setResult('copyError'); }
      }
      return h(Fragment, null, action(t(result === 'copied' ? 'copied' : 'copy'), run, !text, 'pn-quiet'), result === 'copyError' && alert(t(result)));
    }
    function ArchivePage({ client, t, path, setPath, back }) {
      const page = path.at(-1);
      const { request: r, previous = [], priorSources = [] } = page;
      const [search, setSearch] = useState(r.query || '');
      const [result, setResult] = useState(null);
      const [error, setError] = useState(null);
      const [revision, refresh] = useState(0);
      const detail = r.kind === 'group' || r.kind === 'offload';
      useEffect(() => {
        let mounted = true;
        setError(null); setResult(null);
        client.browse(detail ? r : { ...r, limit: 10 }).then(value => { if (mounted) setResult(value); },
          e => { if (mounted) setError(errorText(e)); });
        return () => { mounted = false; };
      }, [client, r, revision]);
      const replace = next => setPath([...path.slice(0, -1), next]);
      const open = request => setPath([...path, { request }]);
      function submit(term) {
        const query = term.trim();
        setSearch(query);
        if ((r.query || '') === query && !r.cursor) { refresh(revision + 1); return; }
        replace({ request: { kind: r.kind, ...(r.commit ? { commit: r.commit } : {}), ...(query ? { query } : {}) } });
      }
      const data = result?.[r.kind];
      const role = name => ['assistant', 'user', 'tool', 'system'].includes(name) ? t(name) : name;
      function pageButtons(key, next, historyKey, history) {
        if (!history.length && next == null) return null;
        const move = (value, stack) => replace({ ...page, request: { ...r, [key]: value }, [historyKey]: stack });
        const sources = key === 'sourceOffset';
        return row(action(t(sources ? 'earlierSources' : 'previous'), () => move(history.at(-1), history.slice(0,-1)), !history.length),
          small(String(history.length + 1)), action(t(sources ? 'moreSources' : 'next'), () => move(next, [...history, r[key]]), next == null));
      }
      return stack(
        row(back && action('‹ ' + t('back'), back, false, 'pn-quiet'), bold(r.id || r.commit || t(r.kind)),
          action(t('refresh'), () => refresh(revision + 1), !error && !result, 'pn-quiet')),
        !detail && h('form', { className: 'pn-row', onSubmit: e => { e.preventDefault(); submit(search); } },
          h('input', { className: 'pn-search', type: 'search', maxLength: 256, value: search, 'aria-label': t(r.kind + '.search'),
            placeholder: t(r.kind + '.search'), onChange: e => setSearch(e.target.value) }),
          h('button', { type: 'submit' }, t('search')), r.query && action(t('clear'), () => submit(''), false, 'pn-quiet')),
        alert(error), !result && !error && loading(t),
        result && !detail && stack(
          !result.items.length ? note(t(r.query ? 'noResults' : 'noArchive')) : div('', ...result.items.map(item => {
            const shown = [role(item.role) || item.tool, item.active && t(r.kind === 'versions' ? 'currentVersion' : 'activeGroup'),
              n(item.messageCount) && `${t('entries')} ${item.messageCount}`, n(item.summaryCount) && `${t('summary')} ${item.summaryCount}`,
              n(item.tokens) && `${number(item.tokens)} Token`, n(item.sizeBytes) && `${number(item.sizeBytes)} B`, item.createdAt && when(item.createdAt)];
            return entry(item.id || item.commit, shown.filter(Boolean).join(' · '), item.text || item.preview || item.label,
              () => open(archiveTarget(r, item)), item.id || item.commit);
          })), pageButtons('cursor', result.nextCursor, 'previous', previous)),
        result && detail && stack(
          row(small(r.kind === 'offload' ? t('offload') : t(r.id.startsWith('x') ? 'summary' : 'originals')),
            h(Copy, { text: data.text ?? data.content, t })),
          h('pre', { dir: 'auto', tabIndex: 0 }, data.text ?? data.content),
          pageButtons('offset', data.nextOffset, 'previous', previous),
          !!data.sources?.length && div('pn-split', bold(t('sources')), ...data.sources.map(source =>
            entry(source.id, role(source.role), source.preview, source.id !== data.id && (() => open({ kind: 'group', id: source.id })), source.id)),
          pageButtons('sourceOffset', data.nextSourceOffset, 'priorSources', priorSources))));
    }

    function Archive({ t, client, initial, leave }) {
      const [path, setPath] = useState([{ request: initial || { kind: 'groups' } }]);
      const goBack = path.length > 1 ? () => setPath(path.slice(0, -1)) : initial ? leave : null;
      const page = h(ArchivePage, { key: JSON.stringify(path.at(-1).request), t, client, path, setPath, back: goBack });
      return stack(initial ? page : h(Tabs, { label: 'archive', items: ['groups', 'versions', 'offloads'], t,
        value: path[0].request.kind, select: kind => setPath([{ request: { kind } }]) }, page), small(t('privacy')));
    }

    function Session({ client, preferences, t }) {
      const state = useValue(client), prefs = useValue(preferences);
      const [tab, select] = useState('overview');
      const { data, error, failure, saving } = state;
      const locked = !!error || !!saving;
      const toggle = () => client.control({ action: 'set-panel', panel: !data.panelVisible });
      const freeze = () => client.control({ action: 'set-frozen', frozen: !data.frozen });
      let body;
      if (data?.panelVisible) {
        if (tab === 'overview') body = h(Overview, { data, t, client, locked, showCost: prefs.showCost });
        else if (tab === 'records') body = h(Records, { data, t, client });
        else if (tab === 'archive') body = h(Archive, { t, client });
        else body = h(Diagnostics, { t, data, state });
      }
      return h('div', { className: 'penro', 'data-penro-panel': '' }, h('style', null, css), stack(
        row(live(t, state), data && div('pn-row', data.panelVisible && action(t(data.frozen ? 'resume' : 'freeze'), freeze, locked, 'pn-em'),
          action(t(data.panelVisible ? 'hide' : 'show'), toggle, locked, 'pn-quiet'))),
        error && stack(alert(error), action(t('retry'), client.retry)), alert(failure),
        ((!data && !error) || saving) && loading(t),
        data?.panelVisible && h(Fragment, null, alert(data.problem), data.pending && note(t('pendingHint')), data.frozen && note(t('frozenHint')),
          h(Tabs, { items: ['overview', 'records', 'archive', 'diagnostics'], label: 'brand', value: tab, t, select }, body))));
    }
    const Panel = props => h(Session, { ...props, key: props.scopeId });

    // A blank advanced field removes an override. Preserve host defaults when users edit other fields.
    const factors = ['lambda', 'activeWorkHysteresis', 'usableWindow'];
    const switches = ['offload', 'lightModel', 'fidelityContract'];
    const rates = ['inputPrice', 'cachePrice', 'outputPrice'];
    function settingsDraft(settings = {}) {
      const draft = { preset: settings.preset === 'vnext' ? 'latest' : settings.preset ?? '' };
      for (const key of [...switches, ...factors]) draft[key] = String(settings[key] ?? '');
      rates.forEach((key, index) => { draft[key] = String(settings.priceRates?.[index] ?? ''); });
      return draft;
    }
    function settingsPatch(initial, draft) {
      const patch = {};
      if (initial.preset !== draft.preset) patch.preset = draft.preset || null;
      for (const key of switches) {
        if (draft[key] !== initial[key]) patch[key] = draft[key] === '' ? null : draft[key] === 'true';
      }
      for (const key of factors) {
        if (draft[key] === initial[key]) continue;
        const v = draft[key].trim() ? Number(draft[key]) : null;
        if (v !== null && (!(v > 0) || !n(v) || (key === 'usableWindow' && !Number.isSafeInteger(v))))
          return { error: key === 'usableWindow' ? 'invalidWindow' : 'invalidFactor' };
        patch[key] = v;
      }
      if (rates.some(k => draft[k] !== initial[k])) {
        const fields = rates.map(k => draft[k].trim());
        if (fields.every(v => !v)) patch.priceRates = null;
        else {
          const prices = fields.map(Number);
          if (!fields.every(Boolean) || !prices.every(n) || prices[0] < prices[1] || prices[1] <= 0 || prices[2] < 0)
            return { error: 'invalidRates' };
          patch.priceRates = prices;
        }
      }
      return { patch };
    }

    function Settings({ preferences, settings, t }) {
      const prefs = useValue(preferences);
      const [initial, setInitial] = useState(null);
      const [draft, setDraft] = useState(null);
      const [revision, reload] = useState(0);
      const [message, setMessage] = useState(null);
      const [busy, setBusy] = useState(false);
      const writing = useRef(false);
      useEffect(() => {
        let active = true;
        setMessage(null);
        settings.get().then(value => {
          if (!active) return;
          const fields = settingsDraft(value);
          setInitial(fields); setDraft(fields);
        }, e => { if (active) setMessage({ error: errorText(e) }); });
        return () => { active = false; };
      }, [revision, settings]);
      const { patch, error } = draft ? settingsPatch(initial, draft) : {};
      const dirty = !!error || !!Object.keys(patch || {}).length;
      function edit(next) { setDraft(next); setMessage(null); }
      async function save(event) {
        event.preventDefault();
        if (!dirty || error || writing.current) return;
        writing.current = true;
        setBusy(true); setMessage(null);
        try {
          const result = await settings.save(patch);
          if (result.ok !== true) throw Error(t('invalid'));
          setInitial(draft); setMessage({ saved: true });
        } catch (e) { setMessage({ error: errorText(e) }); }
        finally { setBusy(false); writing.current = false; }
      }
      function section(key, ...rows) {
        return h('section', null, h('h3', null, t(key)), div('pn-rows', ...rows));
      }
      const caption = key => t(key === 'preset' ? 'defaultPreset' : key === 'offload' ? 'offloadEnabled' : key);
      function option(key, control, hint) {
        return h('div', { className: 'pn-option', key }, div('pn-label', caption(key), hint && div('pn-sub', hint)), control);
      }
      function display(key) {
        return option(key, h('button', { type: 'button', role: 'switch', 'aria-label': t(key), 'aria-checked': prefs[key], className: 'pn-toggle',
          onClick: () => preferences.change(key, !prefs[key]) }, h('span')));
      }
      function field(key) {
        return { value: draft[key], 'aria-label': caption(key), disabled: busy, onChange: e => edit({ ...draft, [key]: e.target.value }) };
      }
      const choose = (key, choices) => h('select', field(key), ...choices.map(([value, name]) => h('option', { key: value, value }, t(name))));
      const numeric = (key, placeholder) => h('input', { ...field(key), placeholder, type: 'number', step: key === 'usableWindow' ? 1 : 'any', min: key === 'usableWindow' ? 1 : 0 });
      const paper = draft?.preset === 'paper-v1';
      const light = draft?.lightModel === 'true';
      return h('div', { className: 'penro', 'data-penro-settings': '' }, h('style', null, css),
        div('pn-stack pn-settings', section('appearance', display('showStatusBar'), display('showCost')), prefs.temporary && note(t('localOnly')),
          !draft && (message?.error ? stack(alert(message.error), action(t('retry'), () => reload(revision + 1))) : loading(t)),
          draft && h('form', { className: 'pn-stack pn-settings', onSubmit: save },
            section('defaults',
              option('preset', choose('preset', [['', 'auto'], ...PRESETS.map(p => [p, p])]), t((draft.preset || 'latest') + '.hint')),
              ...switches.map(k => option(k, choose(k, [['', 'auto'], ['true', 'on'], ['false', 'off']]), t(k + '.hint')))),
            section('custom', ...factors.map((key, index) => option(key, numeric(key, [light ? '2' : '1', '2', t('auto')][index]),
              paper && index < 2 ? t('paper-v1.' + key) : t(key + '.hint')))),
            section('prices', div('pn-option', div('pn-label', small(t('ratesHint')), div('pn-rates', ...rates.map(k => h('label', { key: k }, t(k), numeric(k, t('auto')))))))),
            small(t('settingsHint')), (busy && loading(t)), alert(error ? t(error) : message?.error),
            row(h('span', { role: 'status', className: 'pn-sub' }, message?.saved ? t('savedSettings') : dirty ? t('unsaved') : ''),
              div('pn-save', action(t('reset'), () => edit(settingsDraft()), busy, 'pn-quiet'),
                dirty && action(t('undo'), () => edit(initial), busy),
                h('button', { type: 'submit', className: 'pn-em', disabled: busy || !dirty || !!error }, t('save')))))));
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, dicts), 'penro-loop: dashboard dictionaries');
      const t = ctx.locale.bind(NS);
      const prefs = preferences();
      const clients = new Map();
      let scope, binding, disposed = false;
      const mounted = Promise.resolve(ctx.remote.$mount(remoteSpec)).then(unmount => {
        if (!disposed) binding = ctx.inject(['remote:penroDashboard', 'remote:penroSettings'], child => {
          scope = child;
          return () => { scope = undefined; };
        });
        return unmount;
      });
      mounted.catch(() => {}); // Surface mount errors in the active view.
      async function remote(namespace) {
        await mounted;
        if (!scope || disposed) throw Error(t('unavailable'));
        return scope.remote[namespace];
      }
      const settings = {
        get: async () => rpc((await remote('penroSettings')).get(), t),
        save: async patch => rpc((await remote('penroSettings')).save(patch), t),
      };
      function sessionInject(id) {
        let client = clients.get(id)?.deref();
        if (!client) {
          client = sessionClient(id, () => remote('penroDashboard'), t);
          for (const [key, ref] of clients) if (!ref.deref()) clients.delete(key);
          clients.set(id, new WeakRef(client));
        }
        return { client, preferences: prefs, scopeId: id };
      }
      function slot(name, options, component) {
        ctx.slots.inject(name, () => ctx.slots.register({ name, id: PACKAGE, locale: NS, ...options }, component));
      }
      const label = () => t('brand');
      slot('conversation.composer.dock', { id: 'penro-loop-status', order: 5, inject: sessionInject }, Status);
      slot('conversation.session.panel.section', { order: 150, label, inject: sessionInject }, Panel);
      slot('settings.section', { order: 60, label, inject: () => ({ preferences: prefs, settings }) }, Settings);
      slot('settings.section.icon', {}, Mark);
      return async () => {
        disposed = true;
        for (const ref of clients.values()) ref.deref()?.stop();
        clients.clear();
        const unmount = await mounted;
        try { await binding?.dispose(); } finally { await unmount(); }
      };
    }
    return { inject: ['slots', 'locale', 'remote'], apply };
  },
});
