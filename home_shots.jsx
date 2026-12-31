// "Browse by cover": a random, visual way into the list, made of the studios' own
// website screenshots.
//   HomeShots — home: two rows drifting slowly in opposite directions, Shuffle, link to /look
//   ShotsWall — /look: every studio with a screenshot, as a wall, in random order
// Only studios with a real screenshot are used (own capture or hand-made one;
// never mshots, never sites that block the capture robot).
const { useState: useHsState, useMemo: useHsMemo, useRef: useHsRef } = React;

function hsShuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function hsPool() {
  const m = window.JADL_SHOTS;
  const all = (window.SITE && window.SITE.studios) || [];
  if (!m) return [];
  return all.filter((s) => {
    const slug = window.studioSlug ? window.studioSlug(s) : "";
    if (!s.url || !slug) return false;
    if (m.manual && m.manual[slug]) return true;
    return !!(m.has && m.has[slug] && !(m.blocked && m.blocked[slug]));
  });
}
function HsCard({ s, go, size, ghost }) {
  const link = window.jadlStudioLink ? window.jadlStudioLink(s, () => go("studio", { name: s.name })) : { onClick: () => go("studio", { name: s.name }) };
  const shot = window.jadlShot(s, 800, 600);
  const place = window.jadlPlace ? window.jadlPlace(s, "primary") : s.city;
  const cat = String(s.category || "").split(",")[0].trim();
  const a11y = ghost ? { "aria-hidden": "true", tabIndex: -1 } : {};
  return React.createElement("a", Object.assign({ className: "hs-card hs-card--" + size, style: { "--col": window.jadlRegionColor ? window.jadlRegionColor(s.country) : "var(--rule)" } }, link, a11y),
    React.createElement("span", { className: "hs-img" },
      React.createElement("img", { src: shot, alt: "", loading: "lazy", decoding: "async", width: 800, height: 600 })),
    React.createElement("span", { className: "hs-cap" },
      React.createElement("span", { className: "hs-name" }, window.RegionDot ? React.createElement(window.RegionDot, { country: s.country }) : null, s.name),
      React.createElement("span", { className: "hs-meta" }, [place, cat].filter(Boolean).join(" · "))));
}

function HomeShots({ go }) {
  const [seed, setSeed] = useHsState(0);
  const list = useHsMemo(() => hsShuffle(hsPool()).slice(0, 32), [seed]);
  const belts = [useHsRef(null), useHsRef(null)];
  const ctl = useHsRef(null); // { nudge(dir) } set by the motion loop

  // Motion: both belts drift slowly in opposite directions (requestAnimationFrame,
  // so the arrows can push them too). Hover or keyboard focus pauses a row.
  // With prefers-reduced-motion there is no drift; the arrows still work.
  React.useEffect(() => {
    const els = belts.map((r) => r.current).filter(Boolean);
    if (els.length < 2) return;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const SPEED = 28; // px per second
    const st = els.map((el, k) => ({ el, x: 0, dir: k ? 1 : -1, paused: false, push: 0, half: 0 }));
    const measure = () => st.forEach((r) => { r.half = r.el.scrollWidth / 2; if (r.dir > 0 && r.x === 0) r.x = -r.half; });
    measure();
    const offs = [];
    st.forEach((r) => {
      const row = r.el.parentElement;
      const on = () => { r.paused = true; }, off = () => { r.paused = row.contains(document.activeElement); };
      row.addEventListener("mouseenter", on); row.addEventListener("mouseleave", off);
      row.addEventListener("focusin", on); row.addEventListener("focusout", () => setTimeout(off, 0));
      offs.push(() => { row.removeEventListener("mouseenter", on); row.removeEventListener("mouseleave", off); row.removeEventListener("focusin", on); });
    });
    window.addEventListener("resize", measure);
    let last = performance.now(), raf = 0;
    const step = (t) => {
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      st.forEach((r) => {
        if (!r.half) return;
        let dx = (!reduce && !r.paused) ? r.dir * SPEED * dt : 0;
        if (r.push) { const p = r.push * Math.min(1, dt * 7); r.push -= p; if (Math.abs(r.push) < 0.5) r.push = 0; dx += p; }
        r.x += dx;
        if (r.x <= -r.half) r.x += r.half;
        if (r.x > 0) r.x -= r.half;
        r.el.style.transform = "translate3d(" + r.x.toFixed(2) + "px,0,0)";
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    ctl.current = {
      nudge(dir) {
        st.forEach((r) => {
          const card = r.el.querySelector(".hs-card");
          const w = card ? card.getBoundingClientRect().width + 16 : 316;
          r.push += -dir * w; // → shows the next covers in both rows
        });
      },
    };
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", measure); offs.forEach((f) => f()); ctl.current = null; };
  }, [seed, list.length]);

  if (list.length < 16) return null;
  const toLook = (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go("look"); };
  const nudge = (d) => ctl.current && ctl.current.nudge(d);
  const onKey = (e) => {
    if (e.key === "ArrowRight") { e.preventDefault(); nudge(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); nudge(-1); }
  };
  const rows = [list.slice(0, 16), list.slice(16, 32)];
  return React.createElement("section", { className: "hs hs--marquee", "aria-label": "Random studios", onKeyDown: onKey },
    React.createElement("div", { className: "wrap" },
      React.createElement("div", { className: "sel-head hs-head" },
        React.createElement("div", null,
          React.createElement(Eyebrow, null, "At random"),
          React.createElement("h2", { style: { marginTop: 14 } }, "Browse by cover")),
        React.createElement("div", { className: "hs-ctrl" },
          React.createElement("a", { className: "hs-all", href: "/look", onClick: toLook }, "See them all \u00a0\u2192"),
          React.createElement("button", { type: "button", className: "hs-btn", "aria-label": "Previous", onClick: () => nudge(-1) }, "\u2190"),
          React.createElement("button", { type: "button", className: "hs-btn", "aria-label": "Next", onClick: () => nudge(1) }, "\u2192"),
          React.createElement("button", { type: "button", className: "hs-shuffle", onClick: () => setSeed(seed + 1) }, "Shuffle")))),
    // Each belt holds its row twice so the loop is seamless; the copy is hidden
    // from screen readers and the keyboard.
    rows.map((row, r) => React.createElement("div", { key: r, className: "hs-row" + (r ? " hs-row--rev" : "") },
      React.createElement("div", { className: "hs-belt", ref: belts[r] },
        row.concat(row).map((s, i) => React.createElement(HsCard, { key: s.name + i, s, go, size: "m", ghost: i >= row.length }))))));
}
window.HomeShots = HomeShots;

// /look — every studio with a screenshot, as a wall, in random order.
// Loads 48 at a time as you scroll; Shuffle deals a new order.
function ShotsWall({ go }) {
  const [seed, setSeed] = useHsState(0);
  const [n, setN] = useHsState(48);
  const all = useHsMemo(() => hsShuffle(hsPool()), [seed]);
  const more = useHsRef(null);
  React.useEffect(() => {
    const el = more.current;
    if (!el || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) setN((x) => Math.min(x + 48, all.length)); }, { rootMargin: "1200px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [all.length, n]);
  const shuffle = () => { setSeed(seed + 1); setN(48); window.scrollTo({ top: 0, behavior: "smooth" }); };
  return React.createElement("div", { className: "view wrap hs-wall" },
    React.createElement("div", { className: "sel-head hs-wall-head" },
      React.createElement("div", null,
        React.createElement(Eyebrow, null, all.length.toLocaleString("en-GB") + " websites, in random order"),
        React.createElement("h2", { role: "heading", "aria-level": 1, style: { marginTop: 14 } }, "Browse by cover")),
      React.createElement("button", { type: "button", className: "hs-shuffle", onClick: shuffle }, "Shuffle")),
    React.createElement("div", { className: "hs-grid" },
      all.slice(0, n).map((s) => React.createElement(HsCard, { key: s.name, s, go, size: "g" }))),
    n < all.length ? React.createElement("div", { ref: more, className: "hs-more" },
      React.createElement("button", { type: "button", className: "hs-shuffle", onClick: () => setN(Math.min(n + 48, all.length)) }, "Show more")) : null);
}
window.ShotsWall = ShotsWall;
