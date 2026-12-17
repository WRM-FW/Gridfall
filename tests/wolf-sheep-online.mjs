import { launch } from './cdp.mjs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';

const SHOTS = path.join(import.meta.dirname, 'shots');
mkdirSync(SHOTS, { recursive: true });
const url = process.env.APP_URL || pathToFileURL(path.join(import.meta.dirname, '..', 'games', 'wolf-sheep', 'index.html')).href;
const A = await launch(url, { port: 9561 });
const B = await launch(url, { port: 9562 });
const R = [];
const t = async (id, fn) => {
  try {
    const d = await fn();
    if (d && typeof d === 'object' && 'pass' in d) R.push({ id, pass: !!d.pass, detail: d.detail });
    else R.push({ id, pass: d === true || d === undefined, detail: typeof d === 'string' ? d : undefined });
  } catch (e) { R.push({ id, pass: false, detail: e.message }); }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (app, expr, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await app.evaluate(`(() => { try { return !!(${expr}); } catch(e) { return false; } })()`)) return true;
    await sleep(150);
  }
  return false;
};
const setOnline = async (app) => app.evaluate(`(() => {
  const m = document.getElementById('mode');
  m.value = 'online';
  m.dispatchEvent(new Event('change'));
  return m.value;
})()`);
const clickText = async (app, text) => app.evaluate(`(() => {
  var b = [...document.querySelectorAll('#wSub button')].find(function(x){ return x.textContent.trim() === ${JSON.stringify(text)}; });
  if (!b) return false; b.click(); return true;
})()`);

try {
  await setOnline(A);
  await setOnline(B);
  await A.clickSel('#wCreate');
  await waitFor(A, 'WNET.connected && WNET.code', 20000);
  const code = await A.evaluate('WNET.code');
  await B.evaluate(`document.getElementById('wCode').value=${JSON.stringify(code)}`);
  await B.clickSel('#wJoin');
  const joined = await waitFor(B, 'WNET.connected && WNET.hasGame', 20000);
  if (!joined) throw new Error('guest did not join wolf-sheep');
  await waitFor(A, 'WNET.hasGame', 8000);

  await t('ws.sides', async () => {
    const a = await A.evaluate('wMySide()');
    const b = await B.evaluate('wMySide()');
    if (a !== 'wolf' || b !== 'sheep') return 'sides ' + JSON.stringify([a, b]);
    return true;
  });

  await t('ws.identity', async () => {
    const a = await A.evaluate(`({ id: document.getElementById('wIdentity').textContent, status: document.getElementById('wStatus').textContent })`);
    const b = await B.evaluate(`({ id: document.getElementById('wIdentity').textContent, status: document.getElementById('wStatus').textContent })`);
    if (a.id !== '房主（玩家A）' || b.id !== '玩家B') return 'identity ' + JSON.stringify([a.id, b.id]);
    if (!b.status.includes('房主（玩家A）')) return 'guest waiting status ' + b.status;
    if (/玩家\s*[2-4]/.test(a.id + b.id + a.status + b.status)) return 'numeric label remains';
    return true;
  });

  await t('ws.host_capture_syncs', async () => {
    await A.evaluate('onPoint(22)'); await sleep(100); await A.evaluate('onPoint(12)');
    if (!await waitFor(B, 'plyCount === 1', 8000)) return 'guest did not get host capture';
    const r = await B.evaluate('({ at12: board[12], at22: board[22], sheep: WOLF_SHEEP.countSheep(board), turn })');
    if (!(r.at12 === 1 && r.at22 === 0 && r.sheep === 14 && r.turn === 'sheep')) return JSON.stringify(r);
    const a = await A.evaluate(`document.getElementById('wStatus').textContent`);
    if (!a.includes('玩家B')) return 'host waiting status ' + a;
    return true;
  });

  await t('ws.guest_move_syncs', async () => {
    await B.evaluate('onPoint(10)'); await sleep(100); await B.evaluate('onPoint(15)');
    if (!await waitFor(A, 'plyCount === 2', 8000)) return 'host did not get guest move';
    const r = await A.evaluate('({ at15: board[15], at10: board[10], turn })');
    return r.at15 === 2 && r.at10 === 0 && r.turn === 'wolf' ? true : JSON.stringify(r);
  });
  await A.screenshot(path.join(SHOTS, 'wolf-sheep-online-game.png'));

  await t('ws.illegal_intent_rejected', async () => {
    /* 客端绕过界面直接发非法意图（非其回合），房主必须拒绝 */
    await B.evaluate(`wSendIntent('move', { move: { from: 11, to: 16, capture: false } })`);
    await sleep(800);
    const ply = await A.evaluate('plyCount');
    return ply === 2 ? true : 'host accepted illegal move, ply=' + ply;
  });

  await t('ws.resign_rematch', async () => {
    await A.clickSel('#wResign');
    if (!await waitFor(B, 'gameOver', 8000)) return 'guest did not see resign';
    const r = await B.evaluate('result');
    if (!r || r.winner !== 'sheep') return 'result ' + JSON.stringify(r);
    await A.clickSel('#wRematch'); await sleep(400); await B.clickSel('#wRematch');
    if (!await waitFor(A, 'WNET.hasGame && !gameOver && plyCount === 0', 10000)) return 'rematch failed';
    if (!await waitFor(B, '!gameOver && plyCount === 0 && WOLF_SHEEP.countSheep(board) === 15', 10000)) return 'guest rematch failed';
    return true;
  });

  await t('ws.swap', async () => {
    await A.clickSel('#wSwap');
    if (!await waitFor(B, 'WNET.swapRequest && WNET.swapRequest.from === "host"', 8000)) return 'guest did not see swap';
    const ok = await clickText(B, '同意换方');
    if (!ok) return 'accept button missing';
    if (!await waitFor(A, 'WNET.hostSide === "sheep"', 8000)) return 'host not swapped';
    if (!await waitFor(B, 'WNET.hostSide === "sheep"', 8000)) return 'guest not swapped';
    const a = await A.evaluate('wMySide()');
    const b = await B.evaluate('wMySide()');
    if (a !== 'sheep' || b !== 'wolf') return 'sides ' + JSON.stringify([a, b]);
    if (await A.evaluate('turn') !== 'wolf') return 'turn not wolf';
    return true;
  });

  await t('ws.guest_wolf_capture', async () => {
    await B.evaluate('onPoint(22)'); await sleep(100); await B.evaluate('onPoint(12)');
    if (!await waitFor(A, 'plyCount === 1 && WOLF_SHEEP.countSheep(board) === 14', 8000)) return 'host did not get guest capture';
    return true;
  });

  const fail = R.filter(r => !r.pass);
  console.log(`WS TOTAL ${R.length} PASS ${R.length - fail.length} FAIL ${fail.length}`);
  R.forEach(r => console.log((r.pass ? 'PASS ' : 'FAIL ') + r.id + (r.detail ? ' :: ' + r.detail : '')));
} finally {
  try { await B.close(); } catch (e) {}
  try { await A.close(); } catch (e) {}
}
