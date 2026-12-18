/**
 * seasonLeague.js
 * 全自動 Q1-Q4 麻將賽季聯賽引擎（對齊 index.html 暖色系與 timestamp / getPureName）
 * - 8 大印記允許包辦（主榜 3 + 效率副榜 2 + 趣味 3）
 * - 效率副榜與銅牆鐵壁門檻：至少 3 場
 * - 生涯卡僅封存「已結算」季度印記，換季不會被洗掉
 */
(() => {
  'use strict';

  const MIN_GAMES_FOR_SUB = 3;

  const QUARTER_META = {
    1: { name: '春季賽', startMonth: 0, endMonth: 2, endDay: 31 },
    2: { name: '夏季賽', startMonth: 3, endMonth: 5, endDay: 30 },
    3: { name: '秋季賽', startMonth: 6, endMonth: 8, endDay: 30 },
    4: { name: '冬季賽', startMonth: 9, endMonth: 11, endDay: 31 },
  };

  let state = {
    seasons: [],
    selectedKey: null,
    subTab: 'avg',
    careerArchive: new Map(),
  };

  function pureNameOf(fullName) {
    if (typeof window.getPureName === 'function') {
      return window.getPureName(fullName);
    }
    return String(fullName || '').split('(')[0].trim();
  }

  function displayNameOf(pureName) {
    if (typeof window.getLatestDisplayName === 'function') {
      return window.getLatestDisplayName(pureName);
    }
    return pureName;
  }

  function signed(val) {
    const n = Number(val);
    if (Number.isNaN(n)) return '-';
    return n > 0 ? `+${val}` : `${val}`;
  }

  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));
  }

  function escapeJsAttr(str) {
    return String(str ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/"/g, '&quot;');
  }

  function parseDate(rawDate) {
    if (!rawDate) return null;
    if (rawDate instanceof Date) {
      return Number.isNaN(rawDate.getTime()) ? null : rawDate;
    }
    const normalized = String(rawDate).trim().replace(/\//g, '-');
    const d = new Date(normalized);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function getSeasonKey(dateObj) {
    const q = Math.floor(dateObj.getMonth() / 3) + 1;
    return `${dateObj.getFullYear()}-Q${q}`;
  }

  function parseSeasonKey(key) {
    const [y, qPart] = String(key).split('-');
    return { year: Number(y), q: Number(String(qPart || 'Q1').replace('Q', '')) };
  }

  function getSeasonBounds(key) {
    const { year, q } = parseSeasonKey(key);
    const meta = QUARTER_META[q] || QUARTER_META[1];
    const start = new Date(year, meta.startMonth, 1, 0, 0, 0, 0);
    const end = new Date(year, meta.endMonth, meta.endDay, 23, 59, 59, 999);
    return { start, end, meta, year, q };
  }

  function groupGamesBySeason(gamesList, now = new Date()) {
    const map = new Map();
    const currentKey = getSeasonKey(now);
    map.set(currentKey, []);

    for (const g of Array.isArray(gamesList) ? gamesList : []) {
      const rawDate = g?.timestamp ?? g?.date ?? g?.playedAt ?? '';
      const d = parseDate(rawDate);
      if (!d || !g?.scores) continue;
      const key = getSeasonKey(d);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(g);
    }

    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([key, seasonGames]) => {
        const { start, end, meta, year, q } = getSeasonBounds(key);
        const ended = now.getTime() > end.getTime();
        const daysLeft = ended ? 0 : Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 86400000));
        return {
          key,
          year,
          q,
          shortTag: `${String(year).slice(-2)}Q${q}`,
          title: `${year} Q${q} ${meta.name}`,
          start,
          end,
          ended,
          daysLeft,
          games: seasonGames,
        };
      });
  }

  function computeSeasonStats(seasonGames) {
    const map = new Map();

    for (const g of seasonGames || []) {
      for (const [fullName, raw] of Object.entries(g.scores || {})) {
        const pure = pureNameOf(fullName);
        if (!pure) continue;
        const score = Number(raw) || 0;
        if (!map.has(pure)) {
          map.set(pure, {
            pureName: pure,
            games: 0,
            wins: 0,
            totalScore: 0,
            maxWin: -Infinity,
            worstLoss: Infinity,
          });
        }
        const p = map.get(pure);
        p.games += 1;
        p.totalScore += score;
        if (score > 0) p.wins += 1;
        if (score > p.maxWin) p.maxWin = score;
        if (score < p.worstLoss) p.worstLoss = score;
      }
    }

    const rows = Array.from(map.values()).map((p) => ({
      ...p,
      avgScore: p.games ? p.totalScore / p.games : 0,
      winRate: p.games ? (p.wins / p.games) * 100 : 0,
      maxWin: p.maxWin === -Infinity ? 0 : p.maxWin,
      worstLoss: p.worstLoss === Infinity ? 0 : p.worstLoss,
    }));

    const mainBoard = [...rows].sort(
      (a, b) => b.totalScore - a.totalScore || a.games - b.games || b.winRate - a.winRate
    );
    const qualified = rows.filter((r) => r.games >= MIN_GAMES_FOR_SUB);
    const avgBoard = [...qualified].sort((a, b) => b.avgScore - a.avgScore || b.totalScore - a.totalScore);
    const winRateBoard = [...qualified].sort((a, b) => b.winRate - a.winRate || b.totalScore - a.totalScore);

    const burstWinner = [...rows].sort((a, b) => b.maxWin - a.maxWin || b.totalScore - a.totalScore)[0] || null;
    const defenseWinner = [...qualified].sort((a, b) => b.worstLoss - a.worstLoss || b.totalScore - a.totalScore)[0] || null;
    const grinderWinner = [...rows].sort((a, b) => b.games - a.games || b.totalScore - a.totalScore)[0] || null;

    const badges = [
      { id: 'champ', icon: '🏆', label: '季冠軍', sub: '主榜 #1', winner: mainBoard[0] || null, metric: mainBoard[0] ? `${signed(mainBoard[0].totalScore)} 分` : '-' },
      { id: 'second', icon: '🥈', label: '季亞軍', sub: '主榜 #2', winner: mainBoard[1] || null, metric: mainBoard[1] ? `${signed(mainBoard[1].totalScore)} 分` : '-' },
      { id: 'third', icon: '🥉', label: '季季軍', sub: '主榜 #3', winner: mainBoard[2] || null, metric: mainBoard[2] ? `${signed(mainBoard[2].totalScore)} 分` : '-' },
      { id: 'sniper', icon: '🎯', label: '精準狙擊', sub: '滿 3 場場均', winner: avgBoard[0] || null, metric: avgBoard[0] ? `${signed(avgBoard[0].avgScore.toFixed(1))} /場` : '-' },
      { id: 'ruler', icon: '👑', label: '穩健統治', sub: '滿 3 場勝率', winner: winRateBoard[0] || null, metric: winRateBoard[0] ? `${winRateBoard[0].winRate.toFixed(1)}%` : '-' },
      { id: 'burst', icon: '💥', label: '一發入魂', sub: '單場最高', winner: burstWinner, metric: burstWinner ? `${signed(burstWinner.maxWin)} 分` : '-' },
      { id: 'defense', icon: '🛡️', label: '銅牆鐵壁', sub: '滿 3 場防禦', winner: defenseWinner, metric: defenseWinner ? `最慘 ${signed(defenseWinner.worstLoss)}` : '-' },
      { id: 'grinder', icon: '🔥', label: '牌桌肝帝', sub: '出賽最多', winner: grinderWinner, metric: grinderWinner ? `${grinderWinner.games} 場` : '-' },
    ];

    const badgeCountByPlayer = new Map();
    for (const b of badges) {
      if (!b.winner) continue;
      badgeCountByPlayer.set(b.winner.pureName, (badgeCountByPlayer.get(b.winner.pureName) || 0) + 1);
    }

    return { rows, mainBoard, avgBoard, winRateBoard, badges, badgeCountByPlayer };
  }

  function buildCareerArchive(seasons) {
    const archive = new Map();
    for (const s of seasons) {
      if (!s.ended || !s.games.length) continue;
      const stats = computeSeasonStats(s.games);
      for (const b of stats.badges) {
        if (!b.winner) continue;
        const key = b.winner.pureName;
        if (!archive.has(key)) {
          archive.set(key, { history: [], counts: new Map() });
        }
        const entry = archive.get(key);
        entry.history.push(`${b.icon} ${s.shortTag} ${b.label}`);
        const baseKey = `${b.icon} ${b.label}`;
        entry.counts.set(baseKey, (entry.counts.get(baseKey) || 0) + 1);
      }
    }
    return archive;
  }

  function renderSeasonView(seasonKey) {
    state.selectedKey = seasonKey;
    const season = state.seasons.find((s) => s.key === seasonKey);
    if (!season) return;

    const stats = computeSeasonStats(season.games);

    const statusEl = document.getElementById('season-status-badge');
    if (statusEl) statusEl.textContent = season.ended ? '■ 已結算' : '● 進行中';

    const rangeEl = document.getElementById('season-date-range');
    if (rangeEl) {
      rangeEl.textContent = `${season.start.toLocaleDateString('zh-TW')} – ${season.end.toLocaleDateString('zh-TW')}`;
    }

    const titleEl = document.getElementById('season-title');
    if (titleEl) titleEl.textContent = season.title;

    const countEl = document.getElementById('season-countdown');
    if (countEl) {
      countEl.innerHTML = season.ended
        ? '已封存'
        : `${season.daysLeft} <span class="text-xs font-normal text-stone-500">天</span>`;
    }

    const gamesEl = document.getElementById('season-total-games');
    if (gamesEl) gamesEl.textContent = String(season.games.length);

    const playersEl = document.getElementById('season-total-players');
    if (playersEl) playersEl.textContent = String(stats.rows.length);

    const hypeEl = document.getElementById('season-hype-text');
    if (hypeEl) {
      if (stats.mainBoard.length >= 2) {
        const p1 = displayNameOf(stats.mainBoard[0].pureName);
        const p2 = displayNameOf(stats.mainBoard[1].pureName);
        const gap = Math.round(stats.mainBoard[0].totalScore - stats.mainBoard[1].totalScore);
        hypeEl.textContent = season.ended
          ? `${p1} 以 ${gap} 分差距帶走本季冠軍。`
          : `第 2 名（${p2}）距離榜首只差 ${gap} 分，季末隨時翻盤！`;
      } else {
        hypeEl.textContent = '本季場次累積中，開桌即可搶占印記。';
      }
    }

    const gridEl = document.getElementById('season-badges-grid');
    if (gridEl) {
      gridEl.innerHTML = stats.badges.map((b) => {
        const winnerDisp = b.winner ? displayNameOf(b.winner.pureName) : '尚未產生';
        return `
          <div class="bg-amber-50/60 border border-amber-200/90 rounded-2xl p-3.5 flex flex-col justify-between gap-2 shadow-sm">
            <div class="flex items-center justify-between">
              <span class="text-xl">${b.icon}</span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-amber-800 border border-amber-200">${escapeHtml(b.sub)}</span>
            </div>
            <div>
              <div class="text-xs text-stone-500 font-semibold">${escapeHtml(b.label)}</div>
              <div class="text-sm font-black text-stone-900 truncate">${escapeHtml(winnerDisp)}</div>
              <div class="text-xs font-bold text-amber-700">${escapeHtml(b.metric)}</div>
            </div>
          </div>
        `;
      }).join('');
    }

    const mainTbody = document.getElementById('season-main-leaderboard');
    if (mainTbody) {
      mainTbody.innerHTML = stats.mainBoard.length
        ? stats.mainBoard.map((r, idx) => {
            const crownCount = stats.badgeCountByPlayer.get(r.pureName) || 0;
            const disp = escapeHtml(displayNameOf(r.pureName));
            const jsName = escapeJsAttr(r.pureName);
            return `
              <tr onclick="typeof openPlayerModal==='function' && openPlayerModal('${jsName}')" class="hover:bg-amber-50/60 transition-colors cursor-pointer">
                <td class="py-3.5 px-4 font-black ${idx === 0 ? 'text-amber-700' : 'text-stone-500'}">#${idx + 1}</td>
                <td class="py-3.5 px-4 font-bold text-amber-900">
                  <span class="underline decoration-amber-300">${disp}</span>
                  ${crownCount > 1 ? `<span class="ml-1.5 text-[10px] px-2 py-0.5 rounded-full bg-amber-700 text-white font-bold">👑×${crownCount}</span>` : ''}
                </td>
                <td class="py-3.5 px-4 text-center text-stone-600">${r.games}</td>
                <td class="py-3.5 px-4 text-center text-stone-600 hidden sm:table-cell">${r.winRate.toFixed(0)}%</td>
                <td class="py-3.5 px-4 text-right font-black ${r.totalScore >= 0 ? 'text-emerald-700' : 'text-rose-700'}">${signed(r.totalScore)}</td>
              </tr>
            `;
          }).join('')
        : `<tr><td colspan="5" class="text-center py-8 text-stone-400">本季尚無牌局紀錄</td></tr>`;
    }

    const subList = document.getElementById('season-sub-leaderboard');
    if (subList) {
      const isAvg = state.subTab === 'avg';
      const qualified = isAvg ? stats.avgBoard : stats.winRateBoard;
      const unqualified = stats.rows.filter((r) => r.games < MIN_GAMES_FOR_SUB);

      const qHtml = qualified.map((r, i) => `
        <div onclick="typeof openPlayerModal==='function' && openPlayerModal('${escapeJsAttr(r.pureName)}')" class="px-4 py-3 flex items-center justify-between hover:bg-amber-50/60 transition-colors cursor-pointer">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-5 text-center text-xs font-black text-amber-700">${i + 1}</span>
            <div class="truncate">
              <div class="text-sm font-bold text-stone-900 truncate">${escapeHtml(displayNameOf(r.pureName))}</div>
              <div class="text-[11px] text-stone-500">已打 ${r.games} 場</div>
            </div>
          </div>
          <span class="text-sm font-black text-amber-800">${isAvg ? signed(r.avgScore.toFixed(1)) : `${r.winRate.toFixed(1)}%`}</span>
        </div>
      `).join('');

      const uHtml = unqualified.map((r) => `
        <div class="px-4 py-3 flex items-center justify-between opacity-65">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-5 text-center text-xs text-stone-400">-</span>
            <div class="truncate">
              <div class="text-sm font-semibold text-stone-700 truncate">${escapeHtml(displayNameOf(r.pureName))}</div>
              <div class="text-[11px] text-amber-700">資格累積中 (${r.games}/${MIN_GAMES_FOR_SUB} 場)</div>
            </div>
          </div>
          <span class="text-xs font-bold text-stone-500">${isAvg ? signed(r.avgScore.toFixed(1)) : `${r.winRate.toFixed(1)}%`}</span>
        </div>
      `).join('');

      subList.innerHTML = (qHtml + uHtml) || '<div class="p-4 text-xs text-stone-400">本季尚無牌局</div>';
    }
  }

  window.switchSeasonSubTab = function switchSeasonSubTab(tab) {
    state.subTab = tab;
    const avgBtn = document.getElementById('sub-tab-avg');
    const winBtn = document.getElementById('sub-tab-winrate');
    const active = 'py-1.5 text-xs font-bold rounded-lg bg-amber-700 text-white shadow-sm transition';
    const idle = 'py-1.5 text-xs font-bold rounded-lg text-stone-600 hover:text-stone-900 transition';
    if (avgBtn) avgBtn.className = tab === 'avg' ? active : idle;
    if (winBtn) winBtn.className = tab === 'winrate' ? active : idle;
    renderSeasonView(state.selectedKey);
  };

  window.renderPlayerSeasonArchive = function renderPlayerSeasonArchive(playerName) {
    const pure = pureNameOf(playerName);
    const container = document.getElementById('modal-season-badges');
    const countEl = document.getElementById('modal-season-badge-count');
    if (!container) return;

    const entry = state.careerArchive.get(pure);
    if (!entry || !entry.history.length) {
      container.innerHTML = '<span class="text-xs text-stone-400">尚無已結算賽季印記</span>';
      if (countEl) countEl.textContent = '0 枚';
      return;
    }

    const stacks = Array.from(entry.counts.entries())
      .filter(([, cnt]) => cnt > 1)
      .map(([t, cnt]) => `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-black bg-amber-700 text-white">${escapeHtml(t)} ×${cnt}</span>`)
      .join('');

    const items = entry.history
      .map((t) => `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-900 border border-amber-300">${escapeHtml(t)}</span>`)
      .join('');

    container.innerHTML = stacks + items;
    if (countEl) countEl.textContent = `${entry.history.length} 枚`;
  };

  window.initSeasonLeague = function initSeasonLeague(gamesList) {
    const source = Array.isArray(gamesList) ? gamesList : (window.games || []);
    const seasons = groupGamesBySeason(source);
    const careerArchive = buildCareerArchive(seasons);
    const selectedKey = state.selectedKey && seasons.some((s) => s.key === state.selectedKey)
      ? state.selectedKey
      : seasons[0]?.key;

    state = { ...state, seasons, selectedKey, careerArchive };

    const selectEl = document.getElementById('season-select');
    if (selectEl) {
      selectEl.innerHTML = seasons.map((s) => `
        <option value="${s.key}" ${s.key === selectedKey ? 'selected' : ''}>
          ${s.ended ? '🏁' : '🔥'} ${escapeHtml(s.title)}（${s.ended ? '已結算' : '進行中'}）
        </option>
      `).join('');
    }

    if (selectedKey) renderSeasonView(selectedKey);
  };

  window.renderSeasonView = renderSeasonView;
})();
