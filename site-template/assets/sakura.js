// 🌸 Lyf · Sakura 主题脚本：飘落的樱花花瓣（Canvas）+ 小动效
(function () {
  const c = document.getElementById('petals'); if (!c) return;
  const ctx = c.getContext('2d'); let W, H, petals = [];
  const N = Math.min(60, Math.max(18, Math.round(window.innerWidth / 24)));
  const resize = () => { W = c.width = window.innerWidth; H = c.height = window.innerHeight; }; resize(); window.addEventListener('resize', resize);
  const colors = ['#ffc9d9', '#ffa8c5', '#ff7eb0', '#ffd6e7', '#f9a8d4'];
  for (let i = 0; i < N; i++) petals.push(spawn(true));
  function spawn(anywhere) { return { x: Math.random() * W, y: anywhere ? Math.random() * H : -20, r: 4 + Math.random() * 7, s: 0.4 + Math.random() * 0.9, a: Math.random() * Math.PI * 2, spin: (Math.random() - 0.5) * 0.03, sway: Math.random() * Math.PI * 2, color: colors[Math.floor(Math.random() * colors.length)], o: 0.5 + Math.random() * 0.5 }; }
  function petal(p) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.globalAlpha = p.o; ctx.fillStyle = p.color; ctx.beginPath(); ctx.moveTo(0, -p.r); ctx.bezierCurveTo(p.r, -p.r, p.r, p.r, 0, p.r); ctx.bezierCurveTo(-p.r, p.r, -p.r * 0.6, -p.r * 0.2, 0, -p.r); ctx.fill(); ctx.restore(); }
  (function tick() { ctx.clearRect(0, 0, W, H); for (const p of petals) { p.sway += 0.01; p.x += Math.sin(p.sway) * 0.6; p.y += p.s; p.a += p.spin; if (p.y > H + 20 || p.x < -20 || p.x > W + 20) Object.assign(p, spawn(false)); petal(p); } requestAnimationFrame(tick); })();
})();
