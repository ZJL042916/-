/**
 * seasonLeague.js
 * 全自動 Q1-Q4 麻將賽季聯賽引擎（GitHub Pages 純前端完整版）
 * - 8 大印記允許包辦（主榜 3 + 效率副榜 2 + 趣味 3）
 * - 效率副榜與銅牆鐵壁門檻：至少 3 場
 * - 生涯卡僅封存「已結算」季度印記，換季不會被洗掉
 * - 相容常見牌局欄位格式（date / scores, 或 players/results 等）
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

  // 找不到外部牌局資料時的備援假資料（僅供首次開頁預覽）
  const FALLBACK_GAMES = [
    { date: '2026-08-12', scores: { '小頭': 210, '牌友A': -80, '牌友B': -70, '牌友C': -60 } },
    { date: '2026-09-05', scores: { '小頭': 145, '牌友A': 60, '牌友B': -115, '牌友C': -90 } },
    { date: '2026-09-21', scores: { '牌友B': 260, '小頭': -40, '牌友A': -110, '牌友C': -110 } },
    { date: '2026-10-18', scores: { '小頭': 180, '牌友A': 120, '牌友B': -150, '牌友C': -150 } },
    { date: '2026-11-04', scores: { '牌友A': 240, '小頭': -35, '牌友B': -95, '牌友C': -110 } },
    { date: '2026-11-29', scores: { '小頭': 165, '牌友C': 90, '牌友A': -120, '牌友B': -135 } },
    { date: '2026-12-11', scores: { '小頭': 149, '牌友A': 178, '牌友B': -160, '牌友C': -167 } },
  ];

  let state = {
    seasons: [],
    selectedKey: null,
    subTab: 'avg',
    careerArchive: new Map(),
  };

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

  function extractScores(game) {
    if (!game || typeof game !== 'object') return {};
    if (game.scores && typeof game.scores === 'object' && !Array.isArray(game.scores)) {
      return game.scores;
    }
    if (Array.isArray(game.players)) {
      const out = {};
      for (const item of game.players) {
        const name = item?.name ?? item?.player;
        if (name) out[name] = Number(item?.score ?? item?.delta ?? 0) || 0;
      }
      return out;
    }
    return {};
  }

  function normalizeGames(gamesList) {
    if (!Array.isArray(gamesList)) return [];
    return gamesList
      .map((g) => {
        const dateVal = g?.date ?? g?.playedAt ?? g?.timestamp ?? '';
        const d = parseDate(dateVal);
        if (!d) return null;
        return {
          date: d.toISOString(),
          dateObj: d,
          scores: extractScores(g),
        };
      })
      .filter(Boolean);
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

  function groupGamesBySeason(rawGamesList, now = new Date()) {
    const normalized = normalizeGames(rawGamesList);
    const map = new Map();
    const currentKey = getSeasonKey(now);
    map.set(currentKey, []);

    for (const g of normalized) {
      const key = getSeasonKey(g.dateObj);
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
      for (const [name, raw] of Object.entries(g.scores || {})) {
        const score = Number(raw) || 0;
        if (!map.has(name)) {
          map.set(name, {
            name,
            games: 0,
            wins: 0,
            totalScore: 0,
            maxWin: -Infinity,
            worstLoss: Infinity,
          });
        }
        const p = map.get(name);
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
      badgeCountByPlayer.set(b.winner.name, (badgeCountByPlayer.get(b.winner.name) || 0) + 1);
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
        if (!archive.has(b.winner.name)) {
          archive.set(b.winner.name, { history: [], counts: new Map() });
        }
        const entry = archive.get(b.winner.name);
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
        : `${season.daysLeft} <span class="text-xs font-normal text-slate-300">天</span>`;
    }

    const gamesEl = document.getElementById('season-total-games');
    if (gamesEl) gamesEl.textContent = String(season.games.length);

    const playersEl = document.getElementById('season-total-players');
    if (playersEl) playersEl.textContent = String(stats.rows.length);

    const hypeEl = document.getElementById('season-hype-text');
    if (hypeEl) {
      if (stats.mainBoard.length >= 2) {
        const gap = Math.round(stats.mainBoard[0].totalScore - stats.mainBoard[1].totalScore);
        hypeEl.textContent = season.ended
          ? `${stats.mainBoard[0].name} 以 ${gap} 分差距帶走本季冠軍。`
          : `第 2 名（${stats.mainBoard[1].name}）距離榜首只差 ${gap} 分，季末隨時翻盤！`;
      } else {
        hypeEl.textContent = '本季場次累積中，開桌即可搶占印記。';
      }
    }

    const gridEl = document.getElementById('season-badges-grid');
    if (gridEl) {
      gridEl.innerHTML = stats.badges.map((b) => `
        <div class="bg-slate-900/90 border border-slate-700/80 rounded-2xl p-3.5 flex flex-col justify-between gap-2">
          <div class="flex items-center justify-between">
            <span class="text-xl">${b.icon}</span>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">${escapeHtml(b.sub)}</span>
          </div>
          <div>
            <div class="text-xs text-slate-400 font-medium">${escapeHtml(b.label)}</div>
            <div class="text-base font-black text-white truncate">${b.winner ? escapeHtml(b.winner.name) : '尚未產生'}</div>
            <div class="text-xs font-mono text-amber-400">${escapeHtml(b.metric)}</div>
          </div>
        </div>
      `).join('');
    }

    const mainTbody = document.getElementById('season-main-leaderboard');
    if (mainTbody) {
      mainTbody.innerHTML = stats.mainBoard.map((r, idx) => {
        const crownCount = stats.badgeCountByPlayer.get(r.name) || 0;
        const safeName = escapeHtml(r.name);
        const jsName = escapeJsAttr(r.name);
        return `
          <tr onclick="typeof openPlayerModal==='function' && openPlayerModal('${jsName}')" class="hover:bg-slate-800/60 transition cursor-pointer">
            <td class="py-3 px-4 text-center font-black ${idx === 0 ? 'text-amber-400' : 'text-slate-300'}">${idx + 1}</td>
            <td class="py-3 px-4 font-bold text-white flex items-center gap-2">
              <span>${safeName}</span>
              ${crownCount > 1 ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">👑×${crownCount}</span>` : ''}
            </td>
            <td class="py-3 px-4 text-center text-slate-300">${r.games}</td>
            <td class="py-3 px-4 text-center text-emerald-400 hidden sm:table-cell">${r.winRate.toFixed(0)}%</td>
            <td class="py-3 px-4 text-right font-mono font-bold ${r.totalScore >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${signed(r.totalScore)}</td>
          </tr>
        `;
      }).join('');
    }

    const subList = document.getElementById('season-sub-leaderboard');
    if (subList) {
      const isAvg = state.subTab === 'avg';
      const qualified = isAvg ? stats.avgBoard : stats.winRateBoard;
      const unqualified = stats.rows.filter((r) => r.games < MIN_GAMES_FOR_SUB);

      const qHtml = qualified.map((r, i) => `
        <div onclick="typeof openPlayerModal==='function' && openPlayerModal('${escapeJsAttr(r.name)}')" class="px-4 py-3 flex items-center justify-between hover:bg-slate-800/50 transition cursor-pointer">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-5 text-center text-xs font-black text-sky-400">${i + 1}</span>
            <div class="truncate">
              <div class="text-sm font-bold text-white truncate">${escapeHtml(r.name)}</div>
              <div class="text-[11px] text-slate-400">已打 ${r.games} 場</div>
            </div>
          </div>
          <span class="font-mono text-sm font-bold text-sky-300">${isAvg ? signed(r.avgScore.toFixed(1)) : `${r.winRate.toFixed(1)}%`}</span>
        </div>
      `).join('');

      const uHtml = unqualified.map((r) => `
        <div class="px-4 py-3 flex items-center justify-between opacity-60">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-5 text-center text-xs text-slate-500">-</span>
            <div class="truncate">
              <div class="text-sm font-medium text-slate-300 truncate">${escapeHtml(r.name)}</div>
              <div class="text-[11px] text-amber-400/80">資格累積中 (${r.games}/${MIN_GAMES_FOR_SUB} 場)</div>
            </div>
          </div>
          <span class="font-mono text-xs text-slate-500">${isAvg ? signed(r.avgScore.toFixed(1)) : `${r.winRate.toFixed(1)}%`}</span>
        </div>
      `).join('');

      subList.innerHTML = (qHtml + uHtml) || '<div class="p-4 text-xs text-slate-400">本季尚無牌局</div>';
    }
  }

  window.switchSeasonSubTab = function switchSeasonSubTab(tab) {
    state.subTab = tab;
    const avgBtn = document.getElementById('sub-tab-avg');
    const winBtn = document.getElementById('sub-tab-winrate');
    const active = 'py-1.5 text-xs font-bold rounded-lg bg-sky-500/20 text-sky-300 border border-sky-400/40 transition';
    const idle = 'py-1.5 text-xs font-bold rounded-lg text-slate-400 hover:text-white transition';
    if (avgBtn) avgBtn.className = tab === 'avg' ? active : idle;
    if (winBtn) winBtn.className = tab === 'winrate' ? active : idle;
    renderSeasonView(state.selectedKey);
  };

  window.renderPlayerSeasonArchive = function renderPlayerSeasonArchive(playerName) {
    const container = document.getElementById('modal-season-badges');
    const countEl = document.getElementById('modal-season-badge-count');
    if (!container) return;

    const entry = state.careerArchive.get(playerName);
    if (!entry || !entry.history.length) {
      container.innerHTML = '<span class="text-xs text-slate-500">尚無已結算賽季印記</span>';
      if (countEl) countEl.textContent = '0 枚';
      return;
    }

    const stacks = Array.from(entry.counts.entries())
      .filter(([, cnt]) => cnt > 1)
      .map(([t, cnt]) => `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-400/20 text-amber-200 border border-amber-300/40">${escapeHtml(t)} ×${cnt}</span>`)
      .join('');

    const items = entry.history
      .map((t) => `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-slate-800 text-slate-100 border border-slate-600">${escapeHtml(t)}</span>`)
      .join('');

    container.innerHTML = stacks + items;
    if (countEl) countEl.textContent = `${entry.history.length} 枚`;
  };

  window.initSeasonLeague = function initSeasonLeague(gamesList) {
    const source = Array.isArray(gamesList) && gamesList.length
      ? gamesList
      : (Array.isArray(window.games) && window.games.length ? window.games : FALLBACK_GAMES);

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

    renderSeasonView(selectedKey);
  };

  window.renderSeasonView = renderSeasonView;
  window.renderSeasonLeague = (gamesList) => window.initSeasonLeague(gamesList);

  document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('tab-season')) {
      window.initSeasonLeague(window.games);
    }
  });
})();
