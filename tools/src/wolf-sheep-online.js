/* 狼羊棋联机：Supabase Realtime Broadcast + Presence，房主权威（与黑白棋社/象棋同一原理） */
"use strict";

var WNET = {
  inited: false, loading: null,
  client: null, channel: null, code: "", role: "", clientId: "",
  connected: false, hostPresent: false, guestPresent: false,
  hostSide: "wolf", seq: 0, lastSeq: -1, hasGame: false,
  swapRequest: null, rematch: { host: false, guest: false },
  busy: false, opponentGone: false, lastSeen: 0, hbTimer: null
};

var W_HOST_LABEL = "房主（玩家A）";
var W_GUEST_LABEL = "玩家B";

function wId() {
  try {
    var k = "gridfall_ws_cid", v = sessionStorage.getItem(k);
    if (!v) { v = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : ("w" + Math.random().toString(36).slice(2)); sessionStorage.setItem(k, v); }
    return v;
  } catch (e) { return "w" + Math.random().toString(36).slice(2); }
}
function wCode() {
  var chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", s = "";
  for (var i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}
function wSideOf(side) { return side === "host" ? WNET.hostSide : (WNET.hostSide === "wolf" ? "sheep" : "wolf"); }
function wMySide() { return wSideOf(WNET.role); }
function wMyTurn() {
  return mode() === "online" && WNET.hasGame && WNET.connected &&
    !gameOver && !WNET.busy && !WNET.opponentGone && turn === wMySide();
}
function wCanSwap() {
  return WNET.hasGame && WNET.connected && !gameOver && plyCount === 0 && !WNET.swapRequest;
}
function wLoadScript(src) {
  return new Promise(function (res, rej) {
    var s = document.createElement("script");
    s.src = src; s.async = true; s.setAttribute("data-online", "1");
    s.onload = function () { res(); }; s.onerror = function () { rej(new Error("无法加载 " + src)); };
    document.head.appendChild(s);
  });
}
function wEnsureLibs() {
  if (window.supabase && window.GRIDFALL_SUPABASE) return Promise.resolve();
  if (WNET.loading) return WNET.loading;
  WNET.loading = Promise.resolve().then(function () {
    if (!window.GRIDFALL_SUPABASE) return wLoadScript("../../shared/supabase-config.js");
  }).then(function () {
    if (!window.supabase) return wLoadScript("../../shared/supabase.js");
  }).catch(function (err) { WNET.loading = null; throw err; });
  return WNET.loading;
}

function wSendIntent(type, data) {
  if (!WNET.channel) return;
  var payload = { from: WNET.clientId, fromSide: WNET.role, type: type };
  if (data) Object.keys(data).forEach(function (k) { payload[k] = data[k]; });
  WNET.channel.send({ type: "broadcast", event: "intent", payload: payload });
}
function wBroadcast() {
  if (!WNET.channel || WNET.role !== "host" || !WNET.hasGame) return;
  WNET.seq++;
  WNET.channel.send({ type: "broadcast", event: "state", payload: {
    fromSide: "host", from: WNET.clientId, seq: WNET.seq,
    board: board.slice(), turn: turn, plyCount: plyCount, noCapturePlies: noCapturePlies,
    lastMove: lastMove, over: gameOver, result: result,
    hostSide: WNET.hostSide, swapRequest: WNET.swapRequest, rematch: WNET.rematch
  }});
  wRender();
}
function wBroadcastBye() {
  if (WNET.channel) WNET.channel.send({ type: "broadcast", event: "bye", payload: { from: WNET.clientId, fromSide: WNET.role } });
}

function wConnect() {
  WNET.seq = 0; WNET.lastSeq = -1; WNET.hasGame = false;
  WNET.swapRequest = null; WNET.rematch = { host: false, guest: false }; WNET.busy = false;
  WNET.opponentGone = false; WNET.hostPresent = false; WNET.guestPresent = false;
  var client = supabase.createClient(window.GRIDFALL_SUPABASE.url, window.GRIDFALL_SUPABASE.key, {
    realtime: { params: { eventsPerSecond: 20 } }
  });
  WNET.client = client;
  var ch = client.channel("gridfall-ws-room-" + WNET.code, {
    config: { broadcast: { self: false, ack: true }, presence: { key: WNET.clientId } }
  });
  WNET.channel = ch;
  ch.on("broadcast", { event: "intent" }, function (p) { if (WNET.role === "host") wHostIntent(p.payload); });
  ch.on("broadcast", { event: "state" }, function (p) { if (WNET.role === "guest") wGuestState(p.payload); });
  ch.on("broadcast", { event: "bye" }, function (p) {
    if (p && p.payload && p.payload.from !== WNET.clientId) wOpponentGone();
  });
  ch.on("broadcast", { event: "ping" }, function () {
    WNET.lastSeen = Date.now();
    if (WNET.role === "guest" && WNET.channel) WNET.channel.send({ type: "broadcast", event: "pong", payload: { from: WNET.clientId } });
  });
  ch.on("broadcast", { event: "pong" }, function () { WNET.lastSeen = Date.now(); });
  ch.on("presence", { event: "sync" }, wSyncPresence);
  ch.on("presence", { event: "join" }, wSyncPresence);
  ch.on("presence", { event: "leave" }, wSyncPresence);
  wRender();
  ch.subscribe(function (status) {
    if (status === "SUBSCRIBED") {
      WNET.connected = true;
      ch.track({ role: WNET.role, clientId: WNET.clientId, at: Date.now() });
      WNET.lastSeen = Date.now();
      if (WNET.hbTimer) clearInterval(WNET.hbTimer);
      WNET.hbTimer = setInterval(wHeartbeat, 5000);
      if (WNET.role === "guest") wSendIntent("hello");
      else wSyncPresence();
      wRender();
    } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
      WNET.connected = false;
      wRender();
    }
  });
}
function wHeartbeat() {
  if (!WNET.connected || !WNET.hasGame) return;
  var now = Date.now();
  if (WNET.role === "host" && WNET.channel && WNET.guestPresent) {
    WNET.channel.send({ type: "broadcast", event: "ping", payload: { from: WNET.clientId, at: now } });
  }
  if (!WNET.opponentGone && now - WNET.lastSeen > 18000) wOpponentGone();
}
function wOpponentGone() {
  WNET.opponentGone = true;
  render();
  wRender();
}
function wSyncPresence() {
  if (!WNET.channel) return;
  var ps = WNET.channel.presenceState(), hosts = [], guests = [];
  Object.keys(ps).forEach(function (k) {
    ps[k].forEach(function (m) {
      if (!m || m.clientId === WNET.clientId) return;
      if (m.role === "host") hosts.push(m);
      if (m.role === "guest") guests.push(m);
    });
  });
  WNET.hostPresent = (WNET.role === "host") || hosts.length > 0;
  WNET.guestPresent = (WNET.role === "guest") || guests.length > 0;
  if ((WNET.role === "host" && guests.length) || (WNET.role === "guest" && hosts.length)) {
    WNET.opponentGone = false;
    WNET.lastSeen = Date.now();
  }
  if (WNET.role === "guest") {
    if (hosts.length) { if (!WNET.hasGame) wSendIntent("sync"); }
    else if (WNET.hasGame) wOpponentGone();
  } else {
    if (guests.length) {
      if (!WNET.hasGame) wHostStart();
      else wBroadcast();
    }
  }
  wRender();
}
function wHostStart() {
  if (WNET.role !== "host") return;
  if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
  board = WOLF_SHEEP.initialBoard();
  turn = "wolf";
  selected = -1;
  gameOver = false;
  result = null;
  moveHistory = [];
  posCounts = new Map();
  posCounts.set(WOLF_SHEEP.positionKey(board, turn), 1);
  noCapturePlies = 0;
  plyCount = 0;
  lastMove = null;
  WNET.hasGame = true;
  WNET.swapRequest = null;
  WNET.rematch = { host: false, guest: false };
  WNET.busy = false;
  el("over").classList.remove("show");
  render();
  wBroadcast();
}
function wGuestState(p) {
  if (!p || p.fromSide !== "host" || typeof p.seq !== "number") return;
  if (p.seq <= WNET.lastSeq) return;
  var wasOver = gameOver;
  WNET.lastSeq = p.seq;
  WNET.hasGame = true;
  WNET.hostSide = p.hostSide;
  WNET.swapRequest = p.swapRequest || null;
  WNET.rematch = p.rematch || { host: false, guest: false };
  WNET.busy = false;
  board = p.board.slice();
  turn = p.turn;
  plyCount = p.plyCount;
  noCapturePlies = p.noCapturePlies;
  lastMove = p.lastMove;
  selected = -1;
  moveHistory = [];
  if (p.over && !wasOver && p.result) {
    finish(p.result.winner, p.result.reason);
  } else {
    gameOver = !!p.over;
    result = p.result || null;
    if (!gameOver) el("over").classList.remove("show");
  }
  render();
  wRender();
}
function wHostIntent(p) {
  if (!p || p.fromSide !== "guest") return;
  WNET.lastSeen = Date.now();
  switch (p.type) {
    case "hello": case "sync": if (WNET.hasGame) wBroadcast(); break;
    case "move": wHostMove("guest", p.move); break;
    case "resign": wHostResign("guest"); break;
    case "rematch": wHostRematch("guest"); break;
    case "swapReq": wHostRequestSwap("guest"); break;
    case "swapResp": wHostRespondSwap("guest", !!p.accept); break;
  }
}
function wHostMove(side, move) {
  if (!WNET.hasGame || gameOver) return false;
  if (turn !== wSideOf(side)) return false;
  if (!WOLF_SHEEP.isLegal(board, turn, move)) return false;
  doMove({ from: move.from, to: move.to, capture: !!move.capture });
  return true;
}
function wHostResign(side) {
  if (!WNET.hasGame || gameOver) return;
  var loser = wSideOf(side);
  var winner = loser === "wolf" ? "sheep" : "wolf";
  finish(winner, (side === "host" ? W_HOST_LABEL : W_GUEST_LABEL) + "认输");
  render();
  wBroadcast();
}
function wHostRematch(side) {
  if (!WNET.hasGame || !gameOver) return;
  WNET.rematch[side] = true;
  if (WNET.rematch.host && WNET.rematch.guest) { wHostStart(); return; }
  wBroadcast();
}
function wHostRequestSwap(side) {
  if (!wCanSwap()) return;
  WNET.swapRequest = { from: side };
  wBroadcast();
}
function wHostRespondSwap(side, accept) {
  if (!WNET.swapRequest || WNET.swapRequest.from === side) return;
  WNET.swapRequest = null;
  if (accept) {
    WNET.hostSide = WNET.hostSide === "wolf" ? "sheep" : "wolf";
    wHostStart();
  } else {
    wBroadcast();
  }
}

/* ---------- 本端操作 ---------- */
function wUserTryMove(move) {
  if (!wMyTurn()) return;
  if (WNET.role === "host") { wHostMove("host", move); return; }
  wSendIntent("move", { move: move });
  selected = -1;
  WNET.busy = true;
  render();
  wRender();
  setTimeout(function () { if (WNET.busy) { WNET.busy = false; render(); wRender(); } }, 4000);
}
function wUserSwapRequest() {
  if (!wCanSwap()) return;
  if (WNET.role === "host") wHostRequestSwap("host");
  else { wSendIntent("swapReq"); WNET.busy = true; wRender(); }
}
function wUserSwapResponse(accept) {
  if (!WNET.swapRequest || WNET.swapRequest.from === WNET.role) return;
  if (WNET.role === "host") wHostRespondSwap("host", !!accept);
  else { wSendIntent("swapResp", { accept: !!accept }); WNET.busy = true; wRender(); }
}
function wUserResign() {
  if (!WNET.hasGame || gameOver) return;
  if (WNET.role === "host") wHostResign("host");
  else wSendIntent("resign");
}
function wUserRematch() {
  if (!WNET.hasGame || !gameOver) return;
  if (WNET.role === "host") wHostRematch("host");
  else { wSendIntent("rematch"); WNET.busy = true; wRender(); }
}
function wCopyText(text, btn) {
  function done() {
    if (!btn) return;
    var old = btn.textContent;
    btn.textContent = "已复制";
    setTimeout(function () { btn.textContent = old; }, 1200);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, function () {});
  }
}

function wCreateRoom() {
  if (WNET.connected) return;
  wEnsureLibs().then(function () {
    WNET.role = "host"; WNET.code = wCode(); WNET.clientId = WNET.clientId || wId(); WNET.hostSide = "wolf";
    wConnect();
  }).catch(function () { el("wStatus").textContent = "联机组件加载失败（需要网络）"; });
}
function wJoinRoom(codeOverride) {
  if (WNET.connected) return;
  var code = (codeOverride || el("wCode").value || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(code)) { el("wStatus").textContent = "请输入 4-8 位房间码"; return; }
  wEnsureLibs().then(function () {
    WNET.role = "guest"; WNET.code = code; WNET.clientId = WNET.clientId || wId();
    wConnect();
  }).catch(function () { el("wStatus").textContent = "联机组件加载失败（需要网络）"; });
}
function wLeaveRoom() {
  if (WNET.hbTimer) { clearInterval(WNET.hbTimer); WNET.hbTimer = null; }
  wBroadcastBye();
  var ch = WNET.channel, cl = WNET.client;
  setTimeout(function () {
    if (ch) { try { ch.unsubscribe(); } catch (e) {} }
    if (cl) { try { cl.removeAllChannels(); } catch (e) {} }
  }, 300);
  WNET.channel = null; WNET.client = null; WNET.connected = false; WNET.hasGame = false;
  WNET.code = ""; WNET.role = ""; WNET.busy = false; WNET.opponentGone = false;
  WNET.swapRequest = null; WNET.rematch = { host: false, guest: false };
  render();
  wRender();
}

/* ---------- 渲染 ---------- */
function wRender() {
  var card = el("onlineCard");
  if (!card) return;
  var isOnline = mode() === "online";
  card.classList.toggle("hidden", !isOnline);
  if (!isOnline) { el("btnRestart").disabled = false; return; }
  el("btnRestart").disabled = !(WNET.hasGame && gameOver);
  var st = el("wStatus"), sub = el("wSub");
  if (!WNET.connected) {
    st.textContent = "未连接";
    sub.textContent = "创建房间，或输入房间码加入。房主默认执狼先行。";
  } else if (!WNET.hasGame) {
    st.textContent = WNET.role === "host" ? "等待" + W_GUEST_LABEL + "加入…" : "已加入，等待" + W_HOST_LABEL + "开局…";
    sub.textContent = WNET.role === "host" ? "把房间码或邀请链接发给" + W_GUEST_LABEL + "。" : "";
  } else if (gameOver) {
    st.textContent = "对局结束 · " + (result && result.winner ? sideName(result.winner) + "获胜" : "和棋");
    sub.textContent = result ? result.reason : "";
  } else {
    st.textContent = wMyTurn() ? "轮到你行动" : "等待" + (WNET.role === "host" ? W_GUEST_LABEL : W_HOST_LABEL) + "行动";
    sub.textContent = "你执" + (wMySide() === "wolf" ? "狼" : "羊") + " · " + sideName(turn) + "行动" + (WNET.busy ? " · 已发送，等待确认…" : "");
  }
  el("wSide").textContent = WNET.hasGame ? (wMySide() === "wolf" ? "狼方" : "羊方") : "—";
  el("wIdentity").textContent = WNET.connected ? (WNET.role === "host" ? W_HOST_LABEL : W_GUEST_LABEL) : "—";
  if (WNET.opponentGone && WNET.connected) {
    var og = document.createElement("div");
    og.style.marginTop = "6px";
    og.textContent = WNET.role === "guest" ? W_HOST_LABEL + "已离开，房间关闭。" : W_GUEST_LABEL + "已离开，等待重连…";
    sub.appendChild(og);
  }
  if (WNET.hasGame && WNET.swapRequest) {
    var sr = WNET.swapRequest;
    var wrap = document.createElement("div");
    wrap.style.marginTop = "6px";
    if (sr.from === WNET.role) {
      wrap.textContent = "已申请换方，等待" + (WNET.role === "host" ? W_GUEST_LABEL : W_HOST_LABEL) + "回应…";
      sub.appendChild(wrap);
    } else {
      wrap.textContent = (sr.from === "host" ? W_HOST_LABEL : W_GUEST_LABEL) + "申请换方";
      var row = document.createElement("div");
      row.className = "w-swap-row";
      var y = document.createElement("button");
      y.type = "button"; y.className = "ctl"; y.textContent = "同意换方";
      y.onclick = function () { wUserSwapResponse(true); };
      var n = document.createElement("button");
      n.type = "button"; n.className = "ctl ghost"; n.textContent = "拒绝";
      n.onclick = function () { wUserSwapResponse(false); };
      row.appendChild(y); row.appendChild(n);
      wrap.appendChild(row);
      sub.appendChild(wrap);
    }
  } else if (WNET.hasGame && gameOver) {
    var tip = document.createElement("div");
    tip.style.marginTop = "6px";
    tip.textContent = "再来一局：" + (WNET.rematch.host ? W_HOST_LABEL + "已准备" : W_HOST_LABEL + "未准备") +
      " · " + (WNET.rematch.guest ? W_GUEST_LABEL + "已准备" : W_GUEST_LABEL + "未准备");
    sub.appendChild(tip);
  }
  el("wCreate").disabled = WNET.connected;
  el("wJoin").disabled = WNET.connected;
  el("wLeave").disabled = !WNET.connected;
  el("wResign").disabled = !(WNET.hasGame && !gameOver);
  el("wRematch").disabled = !(WNET.hasGame && gameOver);
  var sw = el("wSwap");
  sw.classList.toggle("hidden", !(WNET.hasGame && !gameOver));
  sw.disabled = !(WNET.hasGame && wCanSwap());
  sw.textContent = (WNET.swapRequest && WNET.swapRequest.from === WNET.role) ? "已申请换方" : "申请换方";
  el("wRoomInfo").classList.toggle("hidden", !(WNET.connected && WNET.code));
  if (WNET.code) el("wRoomCode").textContent = WNET.code;
}

/* ---------- 初始化 ---------- */
function wRebind(id, fn) {
  var old = el(id);
  if (!old) return;
  var n = old.cloneNode(true);
  old.parentNode.replaceChild(n, old);
  n.addEventListener("click", fn);
}
function wInit() {
  if (WNET.inited) return;
  WNET.inited = true;
  WNET.clientId = wId();
  el("wCreate").addEventListener("click", wCreateRoom);
  el("wJoin").addEventListener("click", function () { wJoinRoom(); });
  el("wLeave").addEventListener("click", wLeaveRoom);
  el("wResign").addEventListener("click", wUserResign);
  el("wRematch").addEventListener("click", wUserRematch);
  el("wSwap").addEventListener("click", wUserSwapRequest);
  el("wCopy").addEventListener("click", function () { wCopyText(WNET.code, el("wCopy")); });
  el("wInvite").addEventListener("click", function () {
    var url = location.origin + location.pathname + "?room=" + WNET.code;
    wCopyText(url, el("wInvite"));
  });
  var input = el("wCode");
  input.addEventListener("input", function () { input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6); });
  input.addEventListener("keydown", function (e) { if (e.key === "Enter") wJoinRoom(); });
  el("mode").addEventListener("change", function () {
    if (mode() !== "online" && WNET.connected) wLeaveRoom();
    wRender();
  });
  wRebind("btnRestart", function () { if (mode() === "online") wUserRematch(); else start(); });
  wRebind("btnAgain", function () { if (mode() === "online") { el("over").classList.remove("show"); wUserRematch(); } else start(); });
  window.addEventListener("pagehide", wBroadcastBye);
  window.addEventListener("beforeunload", wBroadcastBye);
  /* 邀请链接 ?room=CODE：切到联机并直接加入 */
  try {
    var q = new URLSearchParams(location.search);
    var room = (q.get("room") || "").trim().toUpperCase();
    if (/^[A-Z0-9]{4,8}$/.test(room)) {
      el("mode").value = "online";
      start();
      el("wCode").value = room;
      wRender();
      wJoinRoom(room);
      return;
    }
  } catch (e) {}
  wRender();
}
wInit();
