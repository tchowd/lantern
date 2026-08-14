export const DASHBOARD_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>lantern dashboard</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/rrweb-player@2.0.0-alpha.4/dist/style.css" />
<style>
  :root {
    --bg: #0b0d12; --panel: #141821; --panel2: #1b2130; --border: #232a38;
    --text: #e6e9ef; --muted: #8b95a7; --accent: #f5a623; --accent2: #4c8bf5; --ok: #3fb950;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text);
    font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  header { display: flex; align-items: center; gap: 16px; padding: 14px 20px;
    border-bottom: 1px solid var(--border); background: var(--panel); position: sticky; top: 0; z-index: 10; }
  .brand { font-weight: 700; letter-spacing: 0.5px; }
  .brand .dot { color: var(--accent); }
  header select { background: var(--panel2); color: var(--text); border: 1px solid var(--border);
    border-radius: 8px; padding: 6px 10px; font-size: 13px; }
  header .spacer { flex: 1; }
  nav { display: flex; gap: 4px; padding: 0 20px; border-bottom: 1px solid var(--border); background: var(--panel); }
  nav button { background: none; border: none; color: var(--muted); padding: 12px 14px;
    cursor: pointer; font-size: 14px; border-bottom: 2px solid transparent; }
  nav button.active { color: var(--text); border-bottom-color: var(--accent); }
  .filters { display: flex; gap: 8px; padding: 10px 20px; border-bottom: 1px solid var(--border);
    background: var(--panel); flex-wrap: wrap; align-items: center; }
  .filters select, .filters input { background: var(--panel2); color: var(--text);
    border: 1px solid var(--border); border-radius: 8px; padding: 6px 8px; font-size: 12px; max-width: 220px; }
  .filters input::placeholder { color: var(--muted); }
  .filters button { background: var(--panel2); color: var(--muted); border: 1px solid var(--border);
    border-radius: 8px; padding: 6px 10px; font-size: 12px; cursor: pointer; }
  .filters button:hover { color: var(--text); }
  .filters .fsep { flex: 1; }
  main { padding: 20px; max-width: 1200px; margin: 0 auto; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; margin-bottom: 20px; }
  .card { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
  .card .label { color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; }
  .card .value { font-size: 28px; font-weight: 700; margin-top: 6px; }
  .panel { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 20px; }
  .panel h3 { margin: 0 0 12px; font-size: 14px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.5px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); font-size: 13px; }
  th { color: var(--muted); font-weight: 600; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .bar { height: 6px; background: var(--accent2); border-radius: 3px; }
  .row-btn { cursor: pointer; }
  .row-btn:hover td { background: var(--panel2); }
  .muted { color: var(--muted); }
  .empty { color: var(--muted); padding: 24px; text-align: center; }
  .spark { display: flex; align-items: flex-end; gap: 2px; height: 60px; }
  .spark div { flex: 1; background: var(--accent2); border-radius: 2px 2px 0 0; min-height: 2px; }
  .spark.alt div { background: var(--accent); }
  .trends { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  @media (max-width: 640px) { .trends { grid-template-columns: 1fr; } }
  #heatCanvasWrap { position: relative; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; background: #0f1218; }
  #heatCanvas { display: block; width: 100%; }
  #replayTarget { background: #fff; border-radius: 8px; overflow: hidden; }
  .flex { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
  .pill { background: var(--panel2); border: 1px solid var(--border); border-radius: 999px; padding: 2px 10px; font-size: 12px; color: var(--muted); }
  a.pill { text-decoration: none; }
  a.pill:hover { color: var(--text); }
  .error { color: #ff6b6b; padding: 12px; }
  .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; }
  .note { color: var(--muted); margin-bottom: 14px; }
</style>
</head>
<body>
<header>
  <div class="brand">lantern<span class="dot">.</span></div>
  <label class="muted">project
    <select id="projectSel"></select>
  </label>
  <label class="muted">range
    <select id="daysSel">
      <option value="1">24h</option>
      <option value="7" selected>7d</option>
      <option value="30">30d</option>
      <option value="90">90d</option>
    </select>
  </label>
  <div class="spacer"></div>
  <a id="logoutLink" href="/logout" class="pill" style="display:none">logout</a>
  <span class="pill" id="statusPill">loading…</span>
</header>
<nav id="tabs">
  <button data-tab="overview" class="active">Overview</button>
  <button data-tab="audience">Audience</button>
  <button data-tab="sessions">Sessions</button>
  <button data-tab="events">Events</button>
  <button data-tab="heatmap">Heatmap</button>
  <button data-tab="replay">Replay</button>
</nav>
<div id="filters" class="filters">
  <select id="fPage"><option value="">All pages</option></select>
  <select id="fRef"><option value="">All referrers</option></select>
  <select id="fSource"><option value="">utm_source: any</option></select>
  <select id="fMedium"><option value="">utm_medium: any</option></select>
  <select id="fCampaign"><option value="">utm_campaign: any</option></select>
  <input id="fUser" type="text" placeholder="userId" />
  <span class="fsep"></span>
  <button id="fClear">Clear filters</button>
</div>
<main id="view"></main>

<script src="https://cdn.jsdelivr.net/npm/rrweb-player@2.0.0-alpha.4/dist/index.js"></script>
<script>
(function () {
  var state = { project: null, days: 7, tab: "overview" };
  var view = document.getElementById("view");
  var projectSel = document.getElementById("projectSel");
  var daysSel = document.getElementById("daysSel");
  var statusPill = document.getElementById("statusPill");
  var fPage = document.getElementById("fPage");
  var fRef = document.getElementById("fRef");
  var fSource = document.getElementById("fSource");
  var fMedium = document.getElementById("fMedium");
  var fCampaign = document.getElementById("fCampaign");
  var fUser = document.getElementById("fUser");
  var fClear = document.getElementById("fClear");

  function setStatus(text) { statusPill.textContent = text; }

  function readFilters() {
    var f = {};
    if (fPage.value) f.page = fPage.value;
    if (fRef.value) f.referrer = fRef.value;
    if (fSource.value) f.utm_source = fSource.value;
    if (fMedium.value) f.utm_medium = fMedium.value;
    if (fCampaign.value) f.utm_campaign = fCampaign.value;
    var u = (fUser.value || "").trim();
    if (u) f.user = u;
    return f;
  }
  function withFilters(base) {
    var o = {};
    for (var k in base) o[k] = base[k];
    var f = readFilters();
    for (var k2 in f) o[k2] = f[k2];
    return o;
  }
  function fillSelect(sel, values, allLabel) {
    var cur = sel.value;
    var opts = '<option value="">' + esc(allLabel) + "</option>";
    (values || []).forEach(function (v) { opts += '<option value="' + esc(v) + '">' + esc(v) + "</option>"; });
    sel.innerHTML = opts;
    if (cur && (values || []).indexOf(cur) !== -1) sel.value = cur;
  }
  function loadFilters() {
    if (!state.project) return Promise.resolve();
    return api("filters", { project: state.project, days: state.days }).then(function (o) {
      fillSelect(fPage, o.pages, "All pages");
      fillSelect(fRef, o.referrers, "All referrers");
      fillSelect(fSource, o.utmSource, "utm_source: any");
      fillSelect(fMedium, o.utmMedium, "utm_medium: any");
      fillSelect(fCampaign, o.utmCampaign, "utm_campaign: any");
    }).catch(function () {});
  }
  function clearFilters() {
    fPage.value = ""; fRef.value = ""; fSource.value = ""; fMedium.value = ""; fCampaign.value = ""; fUser.value = "";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function qs(params) {
    var parts = [];
    for (var k in params) if (params[k] != null) parts.push(k + "=" + encodeURIComponent(params[k]));
    return parts.length ? "?" + parts.join("&") : "";
  }
  function api(path, params) {
    return fetch("/api/" + path + qs(params || {})).then(function (r) {
      if (!r.ok) return r.json().then(function (j) { throw new Error(j.error || r.statusText); });
      return r.json();
    });
  }
  function fmtDuration(s) {
    s = Math.round(s || 0);
    if (s < 60) return s + "s";
    var m = Math.floor(s / 60), r = s % 60;
    return m + "m " + r + "s";
  }
  function errorBox(e) { return '<div class="error">Error: ' + esc(e.message || e) + "</div>"; }

  function countTable(title, items, total) {
    if (!items || !items.length) return '<div class="panel"><h3>' + esc(title) + '</h3><div class="empty">No data.</div></div>';
    var max = items[0].count || 1;
    var rows = items.map(function (it) {
      var pct = Math.round((it.count / max) * 100);
      return '<tr><td>' + esc(it.key) + '</td><td class="num">' + it.count +
        '</td><td style="width:120px"><div class="bar" style="width:' + pct + '%"></div></td></tr>';
    }).join("");
    return '<div class="panel"><h3>' + esc(title) + '</h3><table><tbody>' + rows + "</tbody></table></div>";
  }

  function spark(series, key, label) {
    if (!series || !series.length) return "";
    var max = Math.max.apply(null, series.map(function (x) { return x[key] || 0; }).concat([1]));
    return series.map(function (p) {
      var v = p[key] || 0;
      var h = Math.round((v / max) * 100);
      return '<div title="' + esc(p.day) + ": " + v + " " + label + '" style="height:' + h + '%"></div>';
    }).join("");
  }

  function pagesTable(title, pages) {
    if (!pages || !pages.length) return '<div class="panel"><h3>' + esc(title) + '</h3><div class="empty">No data.</div></div>';
    var max = pages[0].count || 1;
    var rows = pages.map(function (p) {
      var pct = Math.round((p.count / max) * 100);
      return "<tr><td>" + esc(p.key) + '</td><td class="num">' + p.count +
        '</td><td class="num">' + (p.visitors || 0) + '</td><td class="num">' + fmtDuration(p.avgDuration) +
        '</td><td style="width:100px"><div class="bar" style="width:' + pct + '%"></div></td></tr>';
    }).join("");
    return '<div class="panel"><h3>' + esc(title) + '</h3><table><thead><tr>' +
      '<th>Page</th><th class="num">Views</th><th class="num">Visitors</th><th class="num">Avg</th><th></th>' +
      "</tr></thead><tbody>" + rows + "</tbody></table></div>";
  }

  var renderers = {
    overview: function () {
      return api("overview", withFilters({ project: state.project, days: state.days })).then(function (d) {
        return '' +
          '<div class="cards">' +
            '<div class="card"><div class="label">Pageviews</div><div class="value">' + d.pageviews + '</div></div>' +
            '<div class="card"><div class="label">Unique sessions</div><div class="value">' + d.uniqueSessions + '</div></div>' +
            '<div class="card"><div class="label">Avg duration</div><div class="value">' + fmtDuration(d.avgDurationSeconds) + '</div></div>' +
          '</div>' +
          '<div class="trends">' +
            '<div class="panel"><h3>Pageviews per day</h3><div class="spark">' + spark(d.timeseries, "views", "views") + '</div></div>' +
            '<div class="panel"><h3>Unique visitors per day</h3><div class="spark alt">' + spark(d.timeseries, "visitors", "visitors") + '</div></div>' +
          '</div>' +
          pagesTable("Top pages", d.topPages) +
          countTable("Top referrers", d.topReferrers);
      });
    },
    audience: function () {
      return api("demographics", withFilters({ project: state.project, days: state.days })).then(function (d) {
        var blocks = [
          countTable("Countries", d.countries),
          countTable("Devices", d.devices),
          countTable("Browsers", d.browsers),
          countTable("Operating systems", d.os),
          countTable("Screen width", d.screens),
          countTable("Regions", d.regions),
          countTable("Cities", d.cities)
        ].join("");
        return '<div class="note">Geo is from pageviews in range. Device / browser / OS / screen sampled from ' +
          (d.sampledSessions || 0) + ' recent sessions (sessions are not project-tagged).</div>' +
          '<div class="grid2">' + blocks + "</div>";
      });
    },
    sessions: function () {
      return api("sessions", withFilters({ project: state.project, limit: 100 })).then(function (rows) {
        if (!rows.length) return '<div class="panel"><div class="empty">No sessions yet.</div></div>';
        var body = rows.map(function (s) {
          var geo = [s.city, s.region, s.country].filter(Boolean).join(", ");
          return "<tr>" +
            "<td>" + esc((s.device_type || "?")) + "</td>" +
            "<td>" + esc((s.browser || "?") + " / " + (s.os || "?")) + "</td>" +
            "<td>" + esc(geo || "—") + "</td>" +
            '<td class="num">' + (s.page_views || 0) + "</td>" +
            '<td class="num">' + fmtDuration(s.total_duration) + "</td>" +
            "<td>" + esc(s.referrer || "—") + "</td>" +
            '<td class="muted">' + esc((s.session_start || "").slice(0, 16).replace("T", " ")) + "</td>" +
            "</tr>";
        }).join("");
        return '<div class="panel"><h3>Recent sessions</h3><table><thead><tr>' +
          "<th>Device</th><th>Browser / OS</th><th>Location</th>" +
          '<th class="num">Views</th><th class="num">Duration</th><th>Referrer</th><th>Started</th>' +
          "</tr></thead><tbody>" + body + "</tbody></table></div>";
      });
    },
    events: function () {
      return api("events", withFilters({ project: state.project, days: state.days })).then(function (d) {
        var recent = (d.recent || []).map(function (e) {
          var props = e.event_props ? JSON.stringify(e.event_props) : "";
          return "<tr><td>" + esc(e.event_name) + "</td><td>" + esc(e.page_path || "—") +
            '</td><td class="muted">' + esc(props) + '</td><td class="muted">' +
            esc((e.created_at || "").slice(0, 16).replace("T", " ")) + "</td></tr>";
        }).join("");
        return '<div class="cards"><div class="card"><div class="label">Events</div><div class="value">' + d.total + "</div></div></div>" +
          '<div class="panel"><h3>Events per day</h3><div class="spark">' + spark(d.timeseries, "count", "events") + '</div></div>' +
          '<div class="grid2">' + countTable("By name", d.byName) + countTable("By page", d.byPage) + '</div>' +
          '<div class="panel"><h3>Recent events</h3>' +
          (recent ? '<table><thead><tr><th>Name</th><th>Page</th><th>Props</th><th>Time</th></tr></thead><tbody>' + recent + "</tbody></table>" : '<div class="empty">No events.</div>') +
          "</div>";
      });
    },
    heatmap: function () {
      return api("heatmap/paths", { project: state.project }).then(function (paths) {
        var opts = paths.map(function (p) { return '<option value="' + esc(p) + '">' + esc(p) + "</option>"; }).join("");
        var html = '<div class="panel"><div class="flex"><h3 style="margin:0">Page</h3>' +
          '<select id="heatPath">' + (opts || '<option value="">(no heatmap data)</option>') + "</select>" +
          '<span id="heatStats" class="pill"></span></div></div>' +
          '<div class="panel"><div id="heatCanvasWrap"><canvas id="heatCanvas" width="1000" height="700"></canvas></div></div>' +
          '<div id="heatSelectors"></div>';
        setTimeout(function () {
          var sel = document.getElementById("heatPath");
          if (sel && paths.length) { sel.onchange = loadHeat; loadHeat(); }
        }, 0);
        return html;
      });
    },
    replay: function () {
      return api("replay/sessions", { project: state.project }).then(function (rows) {
        if (rows && rows.unavailable) return '<div class="panel"><div class="empty">' + esc(rows.reason) + "</div></div>";
        if (!rows.length) return '<div class="panel"><div class="empty">No replay sessions. Enable replay on the provider and handler.</div></div>';
        var body = rows.map(function (s) {
          return '<tr class="row-btn" data-session="' + esc(s.sessionId) + '">' +
            "<td>" + esc(s.sessionId) + "</td><td>" + esc(s.pagePath || "—") +
            '</td><td class="num">' + s.chunks + '</td><td class="muted">' +
            esc((s.lastSeen || "").slice(0, 16).replace("T", " ")) + "</td></tr>";
        }).join("");
        var html = '<div class="panel"><h3>Replay sessions</h3><table><thead><tr>' +
          '<th>Session</th><th>Page</th><th class="num">Chunks</th><th>Last seen</th>' +
          "</tr></thead><tbody>" + body + "</tbody></table></div>" +
          '<div class="panel"><h3>Player</h3><div id="replayTarget"><div class="empty" style="color:#888">Select a session above.</div></div></div>';
        setTimeout(function () {
          var trs = view.querySelectorAll(".row-btn");
          trs.forEach(function (tr) { tr.onclick = function () { playReplay(tr.getAttribute("data-session")); }; });
        }, 0);
        return html;
      });
    }
  };

  function loadHeat() {
    var sel = document.getElementById("heatPath");
    if (!sel || !sel.value) return;
    var canvas = document.getElementById("heatCanvas");
    var stats = document.getElementById("heatStats");
    api("heatmap", { project: state.project, path: sel.value }).then(function (d) {
      stats.textContent = d.clickCount + " clicks · avg scroll depth " + d.avgScrollDepthPct + "%";
      var ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = "lighter";
      (d.clicks || []).forEach(function (c) {
        var x = (c.xPct / 100) * canvas.width;
        var y = (c.yPct / 100) * canvas.height;
        var g = ctx.createRadialGradient(x, y, 0, x, y, 28);
        g.addColorStop(0, "rgba(245,166,35,0.45)");
        g.addColorStop(1, "rgba(245,166,35,0)");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, 28, 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalCompositeOperation = "source-over";
      document.getElementById("heatSelectors").innerHTML = countTable("Most-clicked selectors", d.topSelectors);
    }).catch(function (e) { document.getElementById("heatSelectors").innerHTML = errorBox(e); });
  }

  var currentPlayer = null;
  function playReplay(session) {
    var target = document.getElementById("replayTarget");
    target.innerHTML = '<div class="empty" style="color:#888">Loading…</div>';
    api("replay/chunks", { session: session }).then(function (evts) {
      target.innerHTML = "";
      if (!evts || evts.length < 2) { target.innerHTML = '<div class="empty" style="color:#888">Not enough events to play.</div>'; return; }
      if (typeof rrwebPlayer === "undefined") { target.innerHTML = errorBox(new Error("rrweb-player failed to load (needs internet).")); return; }
      currentPlayer = new rrwebPlayer({ target: target, props: { events: evts, width: target.clientWidth || 900, height: 500, autoPlay: true } });
    }).catch(function (e) { target.innerHTML = errorBox(e); });
  }

  function render() {
    view.innerHTML = '<div class="empty">Loading…</div>';
    if (!state.project) { view.innerHTML = '<div class="empty">No projects found. Once data arrives, it will show up here.</div>'; return; }
    renderers[state.tab]().then(function (html) { view.innerHTML = html; setStatus("ok"); })
      .catch(function (e) { view.innerHTML = errorBox(e); setStatus("error"); });
  }

  document.getElementById("tabs").addEventListener("click", function (e) {
    var btn = e.target.closest("button");
    if (!btn) return;
    state.tab = btn.getAttribute("data-tab");
    var all = document.querySelectorAll("#tabs button");
    all.forEach(function (b) { b.classList.toggle("active", b === btn); });
    render();
  });
  daysSel.onchange = function () { state.days = Number(daysSel.value); loadFilters().then(render); };
  projectSel.onchange = function () { state.project = projectSel.value; clearFilters(); loadFilters().then(render); };

  [fPage, fRef, fSource, fMedium, fCampaign].forEach(function (sel) { sel.onchange = render; });
  fUser.onchange = render;
  fClear.onclick = function () { clearFilters(); render(); };

  if (window.__lanternAuth) {
    var lo = document.getElementById("logoutLink");
    if (lo) lo.style.display = "inline-block";
  }
  if (window.__lanternReadOnly) {
    fUser.disabled = true;
    fUser.placeholder = "userId (unavailable — read-only key)";
  }

  api("projects").then(function (projects) {
    projectSel.innerHTML = projects.map(function (p) { return '<option value="' + esc(p) + '">' + esc(p) + "</option>"; }).join("");
    state.project = projects[0] || null;
    return loadFilters();
  }).then(function () { render(); }).catch(function (e) { view.innerHTML = errorBox(e); setStatus("error"); });
})();
</script>
</body>
</html>`;
