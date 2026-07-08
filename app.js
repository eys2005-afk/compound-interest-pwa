(function () {
  "use strict";

  var STORAGE_KEY = "cip_saved_calcs_v1";
  var COLORS = ["#22c55e", "#38bdf8", "#f59e0b"];
  var MAX_SCENARIOS = 3;

  var scenariosContainer = document.getElementById("scenariosContainer");
  var template = document.getElementById("scenarioTemplate");
  var addScenarioBtn = document.getElementById("addScenarioBtn");
  var calcBtn = document.getElementById("calcBtn");
  var saveBtn = document.getElementById("saveBtn");
  var resultsCard = document.getElementById("resultsCard");
  var resultTableBody = document.getElementById("resultTableBody");
  var chartLegend = document.getElementById("chartLegend");
  var savedList = document.getElementById("savedList");
  var savedEmptyNote = document.getElementById("savedEmptyNote");
  var toastEl = document.getElementById("toast");
  var canvas = document.getElementById("chart");
  var ctx = canvas.getContext("2d");

  var lastResults = null; // cached for redraw on resize

  // ---------- formatting ----------

  function fmtCurrency(n) {
    var rounded = Math.round(n);
    return "₪" + rounded.toLocaleString("he-IL");
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () {
      toastEl.classList.remove("show");
    }, 2200);
  }

  // ---------- scenario cards ----------

  function addScenario(prefill) {
    var count = scenariosContainer.children.length;
    if (count >= MAX_SCENARIOS) {
      showToast("ניתן להשוות עד " + MAX_SCENARIOS + " תרחישים");
      return;
    }
    var node = template.content.cloneNode(true);
    var el = node.querySelector(".scenario");
    el.dataset.idx = count;
    el.querySelector(".dot").style.background = COLORS[count % COLORS.length];

    var nameInput = el.querySelector(".scenario-name");
    nameInput.value = (prefill && prefill.name) || "תרחיש " + (count + 1);

    if (prefill) {
      el.querySelector(".in-principal").value = prefill.principal;
      el.querySelector(".in-rate").value = prefill.rate;
      el.querySelector(".in-years").value = prefill.years;
      el.querySelector(".in-freq").value = prefill.freq;
      el.querySelector(".in-contribution").value = prefill.contribution;
      el.querySelector(".in-contrib-freq").value = prefill.contribFreq;
      el.querySelector(".in-inflation").value = prefill.inflation;
    }

    el.querySelector(".remove-scenario").addEventListener("click", function () {
      if (scenariosContainer.children.length <= 1) {
        showToast("חייב להישאר תרחיש אחד לפחות");
        return;
      }
      el.remove();
      renumberScenarios();
    });

    scenariosContainer.appendChild(el);
    renumberScenarios();
  }

  function renumberScenarios() {
    Array.prototype.forEach.call(scenariosContainer.children, function (el, i) {
      el.dataset.idx = i;
      el.querySelector(".dot").style.background = COLORS[i % COLORS.length];
    });
    addScenarioBtn.style.display =
      scenariosContainer.children.length >= MAX_SCENARIOS ? "none" : "inline-block";
  }

  function readScenario(el) {
    return {
      name: el.querySelector(".scenario-name").value.trim() || "תרחיש",
      principal: parseFloat(el.querySelector(".in-principal").value) || 0,
      rate: parseFloat(el.querySelector(".in-rate").value) || 0,
      years: Math.max(1, parseInt(el.querySelector(".in-years").value, 10) || 1),
      freq: parseInt(el.querySelector(".in-freq").value, 10) || 12,
      contribution: parseFloat(el.querySelector(".in-contribution").value) || 0,
      contribFreq: el.querySelector(".in-contrib-freq").value,
      inflation: parseFloat(el.querySelector(".in-inflation").value) || 0
    };
  }

  // ---------- calculation ----------

  // Simulates period-by-period using the chosen compounding frequency.
  // Contribution totals are prorated onto each compounding period.
  function simulate(s) {
    var periodsPerYear = s.freq;
    var totalPeriods = s.years * periodsPerYear;
    var ratePerPeriod = (s.rate / 100) / periodsPerYear;

    var contribPerYear = s.contribFreq === "monthly" ? s.contribution * 12 : s.contribution;
    var contribPerPeriod = contribPerYear / periodsPerYear;

    var inflationRate = s.inflation / 100;

    var balance = s.principal;
    var invested = s.principal;

    var points = [{ year: 0, nominal: balance, real: balance, invested: invested }];

    for (var p = 1; p <= totalPeriods; p++) {
      balance = balance * (1 + ratePerPeriod) + contribPerPeriod;
      invested += contribPerPeriod;
      var elapsedYears = p / periodsPerYear;
      var real = balance / Math.pow(1 + inflationRate, elapsedYears);
      points.push({ year: elapsedYears, nominal: balance, real: real, invested: invested });
    }

    var last = points[points.length - 1];
    return {
      name: s.name,
      points: points,
      finalNominal: last.nominal,
      finalReal: last.real,
      totalInvested: last.invested,
      gain: last.nominal - last.invested
    };
  }

  function runCalculation() {
    var scenarioEls = Array.prototype.slice.call(scenariosContainer.children);
    if (!scenarioEls.length) return;

    var results = scenarioEls.map(function (el) {
      return simulate(readScenario(el));
    });

    lastResults = results;
    renderResults(results);
    resultsCard.classList.add("visible");
    resultsCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  // ---------- results table ----------

  function renderResults(results) {
    resultTableBody.innerHTML = "";
    results.forEach(function (r, i) {
      var tr = document.createElement("tr");
      tr.innerHTML =
        '<td><span class="legend-dot" style="background:' + COLORS[i % COLORS.length] + '"></span></td>' +
        '<td class="name-cell">' + escapeHtml(r.name) + "</td>" +
        "<td>" + fmtCurrency(r.totalInvested) + "</td>" +
        "<td>" + fmtCurrency(r.finalNominal) + "</td>" +
        "<td>" + fmtCurrency(r.finalReal) + "</td>" +
        "<td>" + fmtCurrency(r.gain) + "</td>";
      resultTableBody.appendChild(tr);
    });

    chartLegend.innerHTML = results
      .map(function (r, i) {
        return (
          '<span><span class="legend-dot" style="background:' +
          COLORS[i % COLORS.length] +
          '"></span>' +
          escapeHtml(r.name) +
          "</span>"
        );
      })
      .join("");

    drawChart(results);
  }

  function escapeHtml(str) {
    var div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  // ---------- canvas chart (no external deps, works fully offline) ----------

  function drawChart(results) {
    var dpr = window.devicePixelRatio || 1;
    var displayWidth = canvas.clientWidth || 680;
    var displayHeight = canvas.clientHeight || 260;
    canvas.width = displayWidth * dpr;
    canvas.height = displayHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var W = displayWidth, H = displayHeight;
    var padL = 60, padR = 14, padT = 14, padB = 26;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;

    ctx.clearRect(0, 0, W, H);

    var maxYear = Math.max.apply(null, results.map(function (r) {
      return r.points[r.points.length - 1].year;
    }));
    var maxVal = 0;
    results.forEach(function (r) {
      r.points.forEach(function (p) {
        if (p.nominal > maxVal) maxVal = p.nominal;
      });
    });
    if (maxVal <= 0) maxVal = 1;
    maxVal *= 1.08;

    function xPos(year) { return padL + (year / maxYear) * plotW; }
    function yPos(val) { return padT + plotH - (val / maxVal) * plotH; }

    // grid + axis labels
    ctx.strokeStyle = "#334155";
    ctx.fillStyle = "#94a3b8";
    ctx.font = "10px Segoe UI, Arial";
    ctx.lineWidth = 1;

    var gridLines = 4;
    for (var g = 0; g <= gridLines; g++) {
      var val = (maxVal / gridLines) * g;
      var y = yPos(val);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();
      var label = val >= 1000 ? Math.round(val / 1000) + "k" : Math.round(val).toString();
      ctx.textAlign = "left";
      ctx.fillText("₪" + label, 2, y + 3);
    }

    var yearStep = Math.max(1, Math.round(maxYear / 5));
    ctx.textAlign = "center";
    for (var yr = 0; yr <= maxYear; yr += yearStep) {
      var x = xPos(yr);
      ctx.fillText(Math.round(yr) + "y", x, H - 8);
    }

    // series
    results.forEach(function (r, i) {
      var color = COLORS[i % COLORS.length];

      drawLine(r.points, "nominal", color, false);
      drawLine(r.points, "real", color, true);
    });

    function drawLine(points, field, color, dashed) {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      if (dashed) ctx.setLineDash([5, 4]); else ctx.setLineDash([]);
      points.forEach(function (p, idx) {
        var x = xPos(p.year);
        var y = yPos(p[field]);
        if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  window.addEventListener("resize", debounce(function () {
    if (lastResults) drawChart(lastResults);
  }, 150));

  function debounce(fn, wait) {
    var t;
    return function () {
      clearTimeout(t);
      var args = arguments;
      t = setTimeout(function () { fn.apply(null, args); }, wait);
    };
  }

  // ---------- saved calculations (localStorage) ----------

  function loadSaved() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
    } catch (e) {
      return [];
    }
  }

  function persistSaved(list) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  }

  function saveCurrentCalculation() {
    var scenarioEls = Array.prototype.slice.call(scenariosContainer.children);
    var scenarios = scenarioEls.map(readScenario);

    var label = scenarios.map(function (s) { return s.name; }).join(" + ");
    var entry = {
      id: Date.now().toString(36),
      label: label,
      savedAt: new Date().toISOString(),
      scenarios: scenarios
    };

    var list = loadSaved();
    list.unshift(entry);
    persistSaved(list);
    renderSavedList();
    showToast("החישוב נשמר במכשיר");
  }

  function renderSavedList() {
    var list = loadSaved();
    savedList.innerHTML = "";
    savedEmptyNote.style.display = list.length ? "none" : "block";

    list.forEach(function (entry) {
      var item = document.createElement("div");
      item.className = "saved-item";

      var dateStr = new Date(entry.savedAt).toLocaleDateString("he-IL", {
        day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
      });

      item.innerHTML =
        '<div><div class="name">' + escapeHtml(entry.label) + '</div>' +
        '<div class="meta">' + dateStr + " · " + entry.scenarios.length + " תרחישים</div></div>" +
        '<div class="btns">' +
        '<button class="btn-secondary btn-small" data-action="load">טען</button>' +
        '<button class="btn-secondary btn-small" data-action="delete">מחק</button>' +
        "</div>";

      item.querySelector('[data-action="load"]').addEventListener("click", function () {
        loadEntry(entry);
      });
      item.querySelector('[data-action="delete"]').addEventListener("click", function () {
        deleteEntry(entry.id);
      });

      savedList.appendChild(item);
    });
  }

  function loadEntry(entry) {
    scenariosContainer.innerHTML = "";
    entry.scenarios.forEach(function (s) { addScenario(s); });
    runCalculation();
    showToast('"' + entry.label + '" נטען');
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function deleteEntry(id) {
    var list = loadSaved().filter(function (e) { return e.id !== id; });
    persistSaved(list);
    renderSavedList();
  }

  // ---------- events ----------

  addScenarioBtn.addEventListener("click", function () { addScenario(); });
  calcBtn.addEventListener("click", runCalculation);
  saveBtn.addEventListener("click", saveCurrentCalculation);

  // ---------- init ----------

  addScenario();
  renderSavedList();
  runCalculation();

  window.addEventListener("online", updateOfflineBadge);
  window.addEventListener("offline", updateOfflineBadge);
  function updateOfflineBadge() {
    document.getElementById("offlineBadge").style.display = navigator.onLine ? "none" : "inline-flex";
  }
  updateOfflineBadge();

  // ---------- service worker ----------

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("service-worker.js").catch(function () {});
    });
  }
})();
