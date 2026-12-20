/* =========================================================
 * Motion — 두 사이트가 함께 쓰는 모션그래픽 (Claude · 카고호 제작)
 *  · intro   : 첫 화면 타이틀 등장 (글자 하나씩 + 빛 스윕)
 *  · jump    : 우주 → 작업실로 넘어갈 때 하이퍼스페이스 점프
 *  · arrive  : 작업실에 도착할 때 감속하며 사라지는 빛줄기
 *  · starfield : 작업실 배경의 잔잔한 별 흐름
 *  · type    : 프롬프트 타이핑 효과
 * prefers-reduced-motion 이면 모두 즉시 끝난다.
 * ========================================================= */
(function () {
  const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  function overlayCanvas(z = 60) {
    const c = document.createElement("canvas");
    c.className = "motion-canvas";
    Object.assign(c.style, { position: "fixed", inset: "0", width: "100%", height: "100%", zIndex: z, pointerEvents: "none" });
    const dpr = Math.min(devicePixelRatio || 1, 2);
    c.width = innerWidth * dpr; c.height = innerHeight * dpr;
    document.body.appendChild(c);
    const g = c.getContext("2d");
    g.scale(dpr, dpr);
    return { c, g, w: innerWidth, h: innerHeight };
  }

  function makeStars(n, w, h) {
    return Array.from({ length: n }, () => ({
      a: Math.random() * Math.PI * 2,
      r: Math.random() * Math.hypot(w, h) * 0.5,
      s: 0.4 + Math.random() * 1.6,
    }));
  }

  // 빛줄기 그리기: speed(0~1)가 클수록 길어진다
  function drawStreaks(g, w, h, stars, speed, color, dt) {
    const cx = w / 2, cy = h / 2, max = Math.hypot(w, h) * 0.6;
    g.lineCap = "round";
    for (const s of stars) {
      s.r += (40 + s.r * 2.2) * speed * dt * s.s;
      if (s.r > max) { s.r = Math.random() * 30; s.a = Math.random() * Math.PI * 2; }
      const len = 4 + s.r * 0.55 * speed;
      const x1 = cx + Math.cos(s.a) * s.r, y1 = cy + Math.sin(s.a) * s.r;
      const x0 = cx + Math.cos(s.a) * Math.max(0, s.r - len), y0 = cy + Math.sin(s.a) * Math.max(0, s.r - len);
      const grad = g.createLinearGradient(x0, y0, x1, y1);
      grad.addColorStop(0, "rgba(255,255,255,0)");
      grad.addColorStop(1, color);
      g.strokeStyle = grad;
      g.lineWidth = 0.6 + s.s * (0.6 + speed);
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    }
  }

  const Motion = {
    reduce,

    /** 하이퍼스페이스 점프 → 끝나면 done() */
    jump(color = "#bfd8ff", label = "", done = () => {}) {
      if (reduce()) return done();
      const { c, g, w, h } = overlayCanvas(80);
      const stars = makeStars(520, w, h);
      const cap = document.createElement("div");
      cap.className = "jump-caption";
      cap.innerHTML = label;
      document.body.appendChild(cap);
      const DUR = 1500;
      let t0 = null, last = null;
      function step(ts) {
        t0 ??= ts; last ??= ts;
        const t = Math.min(1, (ts - t0) / DUR), dt = (ts - last) / 1000;
        last = ts;
        const speed = t * t * 1.6;
        g.fillStyle = `rgba(2,3,10,${0.25 + t * 0.5})`;
        g.fillRect(0, 0, w, h);
        drawStreaks(g, w, h, stars, speed, color, dt);
        // 중심의 빛 → 마지막에 화면을 덮는 섬광
        const glow = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, 40 + t * t * Math.hypot(w, h));
        glow.addColorStop(0, `rgba(255,255,255,${t * t})`);
        glow.addColorStop(0.4, `${color}${Math.round(t * 120).toString(16).padStart(2, "0")}`);
        glow.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = glow;
        g.fillRect(0, 0, w, h);
        if (t < 1) requestAnimationFrame(step);
        else { sessionStorage.setItem("merge-arrive", color); done(); setTimeout(() => { c.remove(); cap.remove(); }, 400); }
      }
      requestAnimationFrame(step);
    },

    /** 도착: 흰 섬광에서 시작해 빛줄기가 감속하며 사라진다 */
    arrive(color) {
      color = color || sessionStorage.getItem("merge-arrive");
      sessionStorage.removeItem("merge-arrive");
      if (!color || reduce()) return;
      const { c, g, w, h } = overlayCanvas(80);
      const stars = makeStars(420, w, h);
      const DUR = 1300;
      let t0 = null, last = null;
      function step(ts) {
        t0 ??= ts; last ??= ts;
        const t = Math.min(1, (ts - t0) / DUR), dt = (ts - last) / 1000;
        last = ts;
        g.clearRect(0, 0, w, h);
        g.fillStyle = `rgba(2,3,10,${(1 - t) ** 2 * 0.95})`;
        g.fillRect(0, 0, w, h);
        g.globalAlpha = 1 - t;
        drawStreaks(g, w, h, stars, (1 - t) * 1.4, color, dt);
        g.globalAlpha = 1;
        if (t < 0.25) { g.fillStyle = `rgba(255,255,255,${1 - t * 4})`; g.fillRect(0, 0, w, h); }
        if (t < 1) requestAnimationFrame(step); else c.remove();
      }
      requestAnimationFrame(step);
    },

    /** 첫 화면 타이틀 — 글자가 하나씩 떠오르고 빛이 훑고 지나간다 */
    intro(title, subtitle, ms = 2600) {
      if (reduce() || sessionStorage.getItem("merge-intro-seen")) return;
      sessionStorage.setItem("merge-intro-seen", "1");
      const el = document.createElement("div");
      el.className = "intro";
      el.innerHTML = `<div class="intro-title">${[...title].map((ch, i) =>
        `<span style="animation-delay:${i * 45}ms">${ch === " " ? "&nbsp;" : ch}</span>`).join("")}</div>
        <div class="intro-sub">${subtitle}</div><div class="intro-line"></div>
        <div class="intro-skip">클릭하면 건너뛰기</div>`;
      document.body.appendChild(el);
      const close = () => { el.classList.add("out"); setTimeout(() => el.remove(), 700); };
      el.addEventListener("click", close);
      setTimeout(close, ms);
    },

    /** 잔잔한 별 흐름 배경 (canvas 요소에 그림) */
    starfield(canvas, { count = 160, speed = 0.08 } = {}) {
      const g = canvas.getContext("2d");
      let w, h, stars;
      const resize = () => {
        const dpr = Math.min(devicePixelRatio || 1, 2);
        w = canvas.clientWidth; h = canvas.clientHeight;
        canvas.width = w * dpr; canvas.height = h * dpr;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        stars = Array.from({ length: count }, () => ({ x: Math.random() * w, y: Math.random() * h, z: Math.random() }));
      };
      resize();
      addEventListener("resize", resize);
      const still = reduce();
      function step() {
        g.clearRect(0, 0, w, h);
        for (const s of stars) {
          if (!still) { s.x -= (0.2 + s.z) * speed * 6; if (s.x < 0) { s.x = w; s.y = Math.random() * h; } }
          g.fillStyle = `rgba(200,215,255,${0.25 + s.z * 0.6})`;
          g.fillRect(s.x, s.y, 0.6 + s.z * 1.4, 0.6 + s.z * 1.4);
        }
        if (!still) requestAnimationFrame(step);
      }
      step();
    },

    /** 타이핑 효과 — 긴 글은 한 번에 여러 글자씩 */
    type(el, text, totalMs = 1400) {
      if (el._typing) cancelAnimationFrame(el._typing);
      if (reduce()) { el.textContent = text; return; }
      const t0 = performance.now();
      const step = (ts) => {
        const n = Math.min(text.length, Math.ceil(((ts - t0) / totalMs) * text.length));
        el.textContent = text.slice(0, n);
        el.classList.toggle("typing", n < text.length);
        if (n < text.length) el._typing = requestAnimationFrame(step);
      };
      el._typing = requestAnimationFrame(step);
    },
  };

  window.Motion = Motion;
})();
