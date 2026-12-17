// 狼羊棋规则引擎测试：从生成页提取纯引擎段在 Node 中直接运行，无需浏览器。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'games', 'wolf-sheep', 'index.html'), 'utf8');
const start = html.indexOf('/*ENGINE-START*/');
const end = html.indexOf('/*ENGINE-END*/');
if (start < 0 || end < 0) throw new Error('engine markers missing in games/wolf-sheep/index.html');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(html.slice(start, end), sandbox);
const WS = sandbox.WOLF_SHEEP;
if (!WS) throw new Error('WOLF_SHEEP engine not exported');

const R = [];
const t = (id, fn) => {
  try {
    const d = fn();
    R.push({ id, pass: d === true || d === undefined, detail: typeof d === 'string' ? d : undefined });
  } catch (e) { R.push({ id, pass: false, detail: e.message }); }
};
const boardWith = (wolves, sheep) => {
  const b = new Array(25).fill(WS.EMPTY);
  wolves.forEach(i => { b[i] = WS.WOLF; });
  sheep.forEach(i => { b[i] = WS.SHEEP; });
  return b;
};
const hasMove = (moves, from, to, capture) =>
  moves.some(m => m.from === from && m.to === to && m.capture === capture);

t('wolf-sheep.initial', () => {
  const b = WS.initialBoard();
  if (WS.countSheep(b) !== 15) return 'sheep ' + WS.countSheep(b);
  const wolves = b.map((v, i) => v === WS.WOLF ? i : -1).filter(i => i >= 0);
  if (JSON.stringify(wolves) !== JSON.stringify([21, 22, 23])) return 'wolves ' + wolves;
  for (let i = 15; i < 20; i++) if (b[i] !== WS.EMPTY) return 'row4 not empty at ' + i;
  return true;
});

t('wolf-sheep.opening-captures', () => {
  // 开局三只狼正上方隔一空行各有一只羊，都可隔空吃
  const moves = WS.legalMoves(WS.initialBoard(), 'wolf');
  for (const [from, to] of [[21, 11], [22, 12], [23, 13]]) {
    if (!hasMove(moves, from, to, true)) return 'missing capture ' + from + '->' + to;
  }
  return true;
});

t('wolf-sheep.step-move', () => {
  const b = boardWith([12], [0, 1, 2, 3]);
  const moves = WS.legalMoves(b, 'wolf');
  if (!hasMove(moves, 12, 7, false) || !hasMove(moves, 12, 17, false)) return JSON.stringify(moves);
  const next = WS.applyMove(b, 'wolf', { from: 12, to: 7, capture: false });
  if (!next || next[7] !== WS.WOLF || next[12] !== WS.EMPTY) return 'apply failed';
  if (b[12] !== WS.WOLF) return 'input board mutated';
  return true;
});

t('wolf-sheep.capture-over-empty', () => {
  // 狼(22) - 空(17) - 羊(12)：可吃，落到羊的位置
  const b = boardWith([22], [12, 0, 1, 2]);
  if (!hasMove(WS.legalMoves(b, 'wolf'), 22, 12, true)) return 'capture not offered';
  const next = WS.applyMove(b, 'wolf', { from: 22, to: 12, capture: true });
  if (!next || next[12] !== WS.WOLF || next[22] !== WS.EMPTY || WS.countSheep(next) !== 3) return 'capture apply failed';
  return true;
});

t('wolf-sheep.adjacent-sheep-safe', () => {
  // 羊与狼相邻不能吃，也不能走上去
  const b = boardWith([22], [17, 0, 1, 2]);
  const moves = WS.legalMoves(b, 'wolf');
  if (moves.some(m => m.to === 17)) return 'adjacent sheep capturable/movable';
  if (WS.applyMove(b, 'wolf', { from: 22, to: 17, capture: true }) !== null) return 'illegal capture applied';
  return true;
});

t('wolf-sheep.blocked-middle', () => {
  // 中间点有子（羊或狼）时不能隔空吃
  const b1 = boardWith([22], [17, 12, 0, 1]);
  if (hasMove(WS.legalMoves(b1, 'wolf'), 22, 12, true)) return 'capture through sheep';
  const b2 = boardWith([22, 17], [12, 0, 1, 2]);
  if (hasMove(WS.legalMoves(b2, 'wolf'), 22, 12, true)) return 'capture through wolf';
  return true;
});

t('wolf-sheep.no-diagonal', () => {
  const b = boardWith([12], [0, 1, 2, 3]);
  const moves = WS.legalMoves(b, 'wolf');
  if (moves.some(m => [6, 8, 16, 18].includes(m.to))) return 'diagonal move offered';
  const b2 = boardWith([22], [16, 0, 1, 2]); // 羊在狼的斜隔空位置
  if (WS.legalMoves(b2, 'wolf').some(m => m.capture)) return 'diagonal capture offered';
  return true;
});

t('wolf-sheep.sheep-moves-only', () => {
  const b = WS.initialBoard();
  const moves = WS.legalMoves(b, 'sheep');
  if (moves.some(m => m.capture)) return 'sheep capture offered';
  if (moves.some(m => b[m.to] !== WS.EMPTY)) return 'sheep moves onto piece';
  return true;
});

t('wolf-sheep.wolf-wins-below-four', () => {
  const b = boardWith([22, 23, 24], [0, 1, 2]);
  const term = WS.terminal(b, 'sheep');
  if (!term || term.winner !== 'wolf') return JSON.stringify(term);
  const b4 = boardWith([22, 23, 24], [0, 1, 2, 3]);
  if (WS.terminal(b4, 'sheep')) return 'four sheep should not be terminal';
  return true;
});

t('wolf-sheep.sheep-wins-all-trapped', () => {
  // 三只狼在底行被羊贴满上方与两侧，无走法也无吃法
  const b = boardWith([20, 22, 24], [15, 16, 17, 18, 19, 21, 23]);
  if (WS.legalMoves(b, 'wolf').length !== 0) return 'wolves still have moves';
  const term = WS.terminal(b, 'wolf');
  if (!term || term.winner !== 'sheep') return JSON.stringify(term);
  return true;
});

t('wolf-sheep.single-trapped-not-terminal', () => {
  // 一只狼被困、其余能走，不判负
  const b = boardWith([20, 22, 23], [15, 16, 21, 0, 1, 2]);
  const moves = WS.legalMoves(b, 'wolf');
  if (moves.some(m => m.from === 20)) return 'trapped wolf has a move';
  if (moves.length === 0) return 'other wolves should move';
  if (WS.terminal(b, 'wolf')) return 'should not be terminal';
  return true;
});

t('wolf-sheep.sheep-no-move-loses', () => {
  // 羊被狼和边界堵死、无合法移动时狼胜（羊数仍 >= 4）
  const b = boardWith([5, 6, 7, 8, 9], [0, 1, 2, 3, 4]);
  if (WS.legalMoves(b, 'sheep').length !== 0) return 'sheep still have moves: ' + JSON.stringify(WS.legalMoves(b, 'sheep'));
  const term = WS.terminal(b, 'sheep');
  if (!term || term.winner !== 'wolf') return JSON.stringify(term);
  return true;
});

t('wolf-sheep.position-key', () => {
  const b = WS.initialBoard();
  if (WS.positionKey(b, 'wolf') === WS.positionKey(b, 'sheep')) return 'turn not in key';
  const next = WS.applyMove(b, 'wolf', { from: 22, to: 12, capture: true });
  if (WS.positionKey(next, 'sheep') === WS.positionKey(b, 'sheep')) return 'board not in key';
  return true;
});

t('wolf-sheep.ai-legal-and-captures', () => {
  const b = WS.initialBoard();
  for (const diff of ['easy', 'normal', 'hard']) {
    const m = WS.chooseMove(b, 'wolf', diff, () => 0.99);
    if (!m || !WS.isLegal(b, 'wolf', m)) return diff + ' illegal ' + JSON.stringify(m);
  }
  // 普通/困难开局应选择吃子
  for (const diff of ['normal', 'hard']) {
    const m = WS.chooseMove(b, 'wolf', diff);
    if (!m.capture) return diff + ' did not capture at opening: ' + JSON.stringify(m);
  }
  // 羊方 AI 返回合法步
  const after = WS.applyMove(b, 'wolf', { from: 22, to: 12, capture: true });
  const sm = WS.chooseMove(after, 'sheep', 'hard');
  if (!sm || !WS.isLegal(after, 'sheep', sm)) return 'sheep ai illegal';
  return true;
});

t('wolf-sheep.ai-selfplay-terminates', () => {
  // 普通对普通自对弈应在有限步内结束或触发和棋条件，且每步合法
  let board = WS.initialBoard();
  let turn = 'wolf';
  const counts = new Map([[WS.positionKey(board, turn), 1]]);
  let noCapture = 0;
  for (let ply = 0; ply < 400; ply++) {
    const move = WS.chooseMove(board, turn, 'normal');
    if (!move) return 'no move but not terminal at ply ' + ply;
    if (!WS.isLegal(board, turn, move)) return 'illegal at ply ' + ply;
    board = WS.applyMove(board, turn, move);
    noCapture = move.capture ? 0 : noCapture + 1;
    turn = turn === 'wolf' ? 'sheep' : 'wolf';
    if (WS.terminal(board, turn)) return true;
    const key = WS.positionKey(board, turn);
    const seen = (counts.get(key) || 0) + 1;
    counts.set(key, seen);
    if (seen >= 3 || noCapture >= 160) return true;
  }
  return 'selfplay did not terminate in 400 plies';
});

const fail = R.filter(r => !r.pass);
console.log(`WOLF-SHEEP TOTAL ${R.length} PASS ${R.length - fail.length} FAIL ${fail.length}`);
R.forEach(r => console.log((r.pass ? 'PASS ' : 'FAIL ') + r.id + (r.detail ? ' :: ' + r.detail : '')));
if (fail.length) process.exit(1);
