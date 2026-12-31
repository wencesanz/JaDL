// "Browse by cover": a random, visual way into the list, made of the studios' own
// website screenshots.
//   HomeShots — home carousel: one row of large cards, arrows, Shuffle, link to /look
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
function HsCard({ s, go, size }) {
  const link = window.jadlStudioLink ? window.jadlStudioLink(s, () => go("studio", { name: s.name })) : { onClick: () => go("studio", { name: s.name }) };
  const shot = window.jadlShot(s, 800, 600);
  const place = window.jadlPlace ? window.jadlPlace(s, "primary") : s.city;
  const cat = String(s.category || "").split(",")[0].trim();
  return React.createElement("a", Object.assign({ className: "hs-card hs-card--" + size, style: { "--col": window.jadlRegionColor ? window.jadlRegionColor(s.country) : "var(--rule)" } }, link),
    React.createElement("span", { className: "hs-img" },
      React.createElement("img", { src: shot, alt: "", loading: "lazy", decoding: "async", width: 800, height: 600 })),
    React.createElement("span", { className: "hs-cap" },
      React.createElement("span", { className: "hs-name" }, window.RegionDot ? React.createElement(window.RegionDot, { country: s.country }) : null, s.name),
      React.createElement("span", { className: "hs-meta" }, [place, cat].filter(Boolean).join(" · "))));
}

function HomeShots({ go }) {
  const [seed, setSeed] = useHsState(0);
  const list = useHsMemo(() => hsShuffle(hsPool()).slice(0, 24), [seed]);
  const track = useHsRef(null);
  if (list.length < 8) return null;
  function scrollBy(dir) {
    const el = track.current;
    if (!el) return;
    const card = el.querySelector(".hs-card");
    const step = card ? card.getBoundingClientRect().width + 16 : el.clientWidth * 0.8;
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  }
  const toLook = (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go("look"); };
  return React.createElement("section", { className: "hs hs--carousel", "aria-label": "Random studios" },
    React.createElement("div", { className: "wrap" },
      React.createElement("div", { className: "sel-head hs-head" },
        React.createElement("div", null,
          React.createElement(Eyebrow, null, "At random"),
          React.createElement("h2", { style: { marginTop: 14 } }, "Browse by cover")),
        React.createElement("div", { className: "hs-ctrl" },
          React.createElement("a", { className: "hs-all", href: "/look", onClick: toLook }, "See them all \u00a0\u2192"),
          React.createElement("button", { type: "button", className: "hs-btn", "aria-label": "Previous", onClick: () => scrollBy(-1) }, "\u2190"),
          React.createElement("button", { type: "button", className: "hs-btn", "aria-label": "Next", onClick: () => scrollBy(1) }, "\u2192"),
          React.createElement("button", { type: "button", className: "hs-shuffle", onClick: () => { setSeed(seed + 1); if (track.current) track.current.scrollTo({ left: 0 }); } }, "Shuffle")))),
    React.createElement("div", { className: "hs-track", ref: track, tabIndex: 0, "aria-label": "Studio websites, scroll sideways" },
      list.map((s) => React.createElement(HsCard, { key: s.name, s, go, size: "l" }))));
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
