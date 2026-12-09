const {
  useMemo: useCollMm,
  useState: useCollSt
} = React;
function collSlugify(s) {
  return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
const COLLECTION_KINDS = {
  discipline: {
    singular: "discipline",
    plural: "disciplines",
    field: "category",
    index: "byCat",
    label: "Discipline",
    labelPlural: "Disciplines"
  },
  country: {
    singular: "country",
    plural: "countries",
    field: "country",
    index: "byCountry",
    label: "Country",
    labelPlural: "Countries"
  },
  city: {
    singular: "city",
    plural: "cities",
    field: "city",
    index: "byCity",
    label: "City",
    labelPlural: "Cities"
  },
  region: {
    singular: "region",
    plural: "regions",
    field: "region",
    index: "byRegion",
    label: "Region",
    labelPlural: "Regions"
  }
};
const REGION_PLACE = { "UK & Ireland": "the UK & Ireland", "Nordics": "the Nordic countries", "Rest of Europe": "the rest of Europe", "Rest of the world": "the rest of the world" };
function collValues(kind) {
  const d = window.SITE || {};
  const idx = d[COLLECTION_KINDS[kind].index] || {};
  return Object.keys(idx);
}
const _slugMaps = {};
function collSlugToValue(kind, slug) {
  const values = collValues(kind);
  if (!_slugMaps[kind] || !_slugMaps[kind].__n) {
    if (values.length) {
      const m = {
        __n: values.length
      };
      for (const v of values) m[collSlugify(v)] = v;
      _slugMaps[kind] = m;
    }
  }
  return _slugMaps[kind] && _slugMaps[kind][slug] || null;
}
function collStudiosFor(kind, value) {
  const field = COLLECTION_KINDS[kind].field;
  const all = window.SITE && window.SITE.studios || [];
  return all.filter(s => String(s[field] || "").split(",").map(x => x.trim()).includes(value));
}
function collTopDiscs(studios, k) {
  const c = {};
  (studios || []).forEach(s => String(s.category || "").split(",").map(x => x.trim()).filter(Boolean).forEach(d => { c[d] = (c[d] || 0) + 1; }));
  return Object.keys(c).sort((a, b) => c[b] - c[a] || a.localeCompare(b)).slice(0, k);
}
function collCountries(studios) {
  const set = new Set();
  (studios || []).forEach(s => String(s.country || "").split(",").map(x => x.trim()).filter(Boolean).forEach(x => set.add(x)));
  return set.size;
}
function collAnd(list) {
  return list.length < 2 ? list.join("") : list.slice(0, -1).join(", ") + " and " + list[list.length - 1];
}
function collCopy(kind, value, n, studios) {
  const plural = n === 1 ? "studio" : "studios";
  const tops = collTopDiscs(studios, 3);
  if (kind === "discipline") {
    const low = value.toLowerCase();
    const what = /design$/i.test(value) ? value : value + " design";
    const k = collCountries(studios);
    return {
      h1: value,
      title: `${n} ${what.toLowerCase()} ${plural} worldwide, by city and country`,
      desc: `${n} independent ${low} ${plural} and designers${k > 1 ? ` from ${k} countries` : ""}, hand-picked for Just a Design List. Each with a link to its website and work.`
    };
  }
  const place = kind === "region" ? REGION_PLACE[value] || value : value;
  const lead = tops.length ? `: ${tops.slice(0, 2).join(", ")}${tops.length > 2 ? " & more" : ""}` : "";
  return {
    h1: value,
    title: `${n} design ${plural} in ${place}${lead}`,
    desc: `${n} independent design ${plural} in ${place}, hand-picked${tops.length ? ": " + collAnd(tops.map(d => d.toLowerCase())) : ""}. Each with a link to its website and work.`
  };
}
// Discipline within a place ("Branding studios in Berlin"). These pages exist
// (and are prerendered) only when the combination has COMBO_MIN studios.
const COMBO_MIN = 5;
const COMBO_KINDS = ["city", "country"];
function collHasField(s, field, v) {
  return String(s[field] || "").split(",").map(x => x.trim()).includes(v);
}
function collComboStudios(kind, place, disc) {
  return collStudiosFor(kind, place).filter(s => collHasField(s, "category", disc));
}
function collComboExists(kind, place, disc) {
  return COMBO_KINDS.includes(kind) && collComboStudios(kind, place, disc).length >= COMBO_MIN;
}
function collComboSlugToValue(kind, place, slug) {
  const cats = Object.keys((window.SITE || {}).byCat || {});
  const disc = cats.find(c => collSlugify(c) === slug);
  return disc && collComboExists(kind, place, disc) ? disc : null;
}
function collComboCopy(kind, place, disc, n) {
  const what = /design$/i.test(disc) ? disc : disc + " design";
  const plural = n === 1 ? "studio" : "studios";
  return {
    h1: `${disc} in ${place}`,
    title: `${n} ${what.toLowerCase()} ${plural} in ${place}`,
    desc: `${n} independent ${disc.toLowerCase()} ${plural} in ${place}, hand-picked for Just a Design List. Each with a link to its website and work.`
  };
}
function CollChips({
  items,
  onPick
}) {
  if (!items.length) return null;
  return React.createElement("div", {
    className: "chips",
    style: {
      marginTop: 12
    }
  }, items.map(([label, n, go]) => React.createElement("button", {
    key: label,
    onClick: go
  }, label, n != null ? React.createElement("span", {
    className: "num"
  }, " ", n) : null)));
}
function CollStudioList({
  studios,
  go
}) {
  const [limit, setLimit] = useCollSt(60);
  const shown = studios.slice(0, limit);
  return React.createElement(React.Fragment, null, React.createElement("div", {
    className: "st-list",
    style: {
      marginTop: 24
    }
  }, shown.map(s => React.createElement("a", {
    key: s.name,
    className: "studio-row",
    ...(window.jadlStudioLink ? window.jadlStudioLink(s, () => go("studio", { name: s.name })) : { onClick: () => go("studio", { name: s.name }) })
  }, React.createElement("div", {
    className: "t"
  }, window.RegionDot ? React.createElement(window.RegionDot, { country: s.country }) : null, s.name), React.createElement("div", {
    className: "c"
  }, (window.jadlPlace ? window.jadlPlace(s, "short") : [s.city, s.country].filter(Boolean).join(", "))), React.createElement("div", {
    className: "k"
  }, s.category), React.createElement("div", {
    className: "u"
  }, (s.url || "").replace(/^https?:\/\//, "").replace(/\/$/, "")), React.createElement("div", {
    className: "arr"
  }, "\u2192")))), studios.length > limit && React.createElement("button", {
    onClick: () => setLimit(n => n + 120),
    className: "link",
    style: {
      marginTop: 28,
      fontFamily: "var(--mono)",
      fontSize: 12,
      letterSpacing: ".06em",
      textTransform: "uppercase",
      color: "var(--accent-text, var(--accent))"
    }
  }, "Show more \u2014 ", studios.length - limit, " remaining"));
}
function CollectionView({
  kind,
  value,
  sub,
  go
}) {
  const d = window.SITE || {};
  const cfg = COLLECTION_KINDS[kind];
  const studios = useCollMm(() => (sub ? collComboStudios(kind, value, sub) : collStudiosFor(kind, value)).sort((a, b) => (a.name || "").localeCompare(b.name || "")), [kind, value, sub]);
  const facets = useCollMm(() => {
    const disc = {},
      countries = {},
      cities = {};
    for (const s of studios) {
      s.category.split(",").map(x => x.trim()).filter(Boolean).forEach(c => disc[c] = (disc[c] || 0) + 1);
      s.country.split(",").map(x => x.trim()).filter(Boolean).slice(0, kind === "region" ? 1 : 99).forEach(c => countries[c] = (countries[c] || 0) + 1);
      s.city.split(",").map(x => x.trim()).filter(Boolean).slice(0, kind === "region" ? 1 : 99).forEach(c => cities[c] = (cities[c] || 0) + 1);
    }
    const rank = (obj, exclude) => Object.entries(obj).filter(([k]) => k !== exclude).sort((a, b) => b[1] - a[1]);
    return {
      disc: rank(disc, kind === "discipline" ? value : sub || null),
      countries: rank(countries, kind === "country" ? value : null),
      cities: rank(cities, kind === "city" ? value : null)
    };
  }, [studios, kind, value, sub]);
  if (!value) {
    return React.createElement("div", {
      className: "view wrap",
      style: {
        paddingTop: 120
      }
    }, React.createElement("p", {
      style: {
        fontFamily: "var(--serif)",
        fontSize: 32
      }
    }, "Collection not found."), React.createElement("button", {
      onClick: () => go("index"),
      className: "link",
      style: {
        fontFamily: "var(--mono)",
        fontSize: 12
      }
    }, "\u2190 Back to the index"));
  }
  const copy = sub ? collComboCopy(kind, value, sub, studios.length) : collCopy(kind, value, studios.length, studios);
  return React.createElement("div", {
    className: "view wrap"
  }, React.createElement("div", {
    className: "pd-topbar"
  }, sub ? React.createElement("button", {
    onClick: () => go("collection", {
      kind,
      value
    }),
    className: "back-btn",
    "aria-label": `All studios in ${value}`
  }, React.createElement("span", {
    className: "arr"
  }, "\u2190"), React.createElement("span", null, "All studios in ", value)) : React.createElement("button", {
    onClick: () => go("collectionHub", {
      kind: cfg.plural
    }),
    className: "back-btn",
    "aria-label": `All ${cfg.labelPlural}`
  }, React.createElement("span", {
    className: "arr"
  }, "\u2190"), React.createElement("span", null, "All ", cfg.labelPlural.toLowerCase()))), React.createElement("div", {
    className: "pd-head",
    style: {
      marginTop: 8
    }
  }, React.createElement("div", null, React.createElement(Eyebrow, null, React.createElement("span", null, sub ? `${cfg.label} \u00B7 ${sub}` : cfg.label)), React.createElement("h2", {
    role: "heading", "aria-level": 1, 
    style: {
      marginTop: 14
    }
  }, copy.h1), React.createElement("p", {
    style: {
      marginTop: 14,
      maxWidth: 640,
      color: "var(--ink-2)",
      fontFamily: "var(--serif)",
      fontSize: 20,
      lineHeight: 1.5
    }
  }, studios.length, " ", sub ? sub.toLowerCase() + " " : "design ", studios.length === 1 ? "studio" : "studios", kind === "city" || kind === "country" || kind === "region" ? " based here" : " in the index", "."), sub ? null : React.createElement("a", {
    className: "coll-feed",
    href: `/feeds/${cfg.singular}/${collSlugify(value)}.xml`,
    target: "_blank",
    rel: "noopener",
    title: `RSS feed of new studios: ${copy.h1}`
  }, React.createElement("span", null, "Follow new studios here (RSS)"), React.createElement("span", {
    className: "arr",
    "aria-hidden": "true"
  }, window.jadlArrowNE ? window.jadlArrowNE() : "\u2197")))), React.createElement("div", {
    className: "coll-facets"
  }, kind !== "discipline" && !sub && facets.disc.length > 0 && React.createElement("div", null, React.createElement("div", {
    className: "lbl"
  }, "By discipline"), React.createElement(CollChips, {
    items: facets.disc.slice(0, 12).map(([c, n]) => [c, n, () => go("collection", !sub && collComboExists(kind, value, c) ? {
      kind,
      value,
      sub: c
    } : {
      kind: "discipline",
      value: c
    })])
  })), kind !== "country" && facets.countries.length > 1 && React.createElement("div", null, React.createElement("div", {
    className: "lbl"
  }, "By country"), React.createElement(CollChips, {
    items: facets.countries.slice(0, 12).map(([c, n]) => [c, n, () => go("collection", {
      kind: "country",
      value: c
    })])
  })), kind !== "city" && facets.cities.length > 1 && React.createElement("div", null, React.createElement("div", {
    className: "lbl"
  }, "By city"), React.createElement(CollChips, {
    items: facets.cities.slice(0, 12).map(([c, n]) => [c, n, () => go("collection", {
      kind: "city",
      value: c
    })])
  }))), React.createElement("div", {
    style: {
      paddingTop: 40
    }
  }, React.createElement(Eyebrow, null, React.createElement("span", null, "The studios")), React.createElement(CollStudioList, {
    studios: studios,
    go: go
  })));
}
function CollectionHubView({
  kind,
  go
}) {
  const singular = Object.keys(COLLECTION_KINDS).find(k => COLLECTION_KINDS[k].plural === kind) || "discipline";
  const cfg = COLLECTION_KINDS[singular];
  const d = window.SITE || {};
  const rows = useCollMm(() => {
    const idx = d[cfg.index] || {};
    return Object.entries(idx).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [kind]);
  const max = rows[0]?.[1] || 1;
  return React.createElement("div", {
    className: "view wrap"
  }, React.createElement("div", {
    className: "pd-head"
  }, React.createElement("div", null, React.createElement(Eyebrow, null, React.createElement("span", null, "Browse")), React.createElement("h2", {
    role: "heading", "aria-level": 1, 
    style: {
      marginTop: 14
    }
  }, cfg.labelPlural), React.createElement("p", {
    style: {
      marginTop: 14,
      maxWidth: 640,
      color: "var(--ink-2)",
      fontFamily: "var(--serif)",
      fontSize: 20,
      lineHeight: 1.5
    }
  }, rows.length, " ", cfg.labelPlural.toLowerCase(), " represented across the index. Pick one to see its studios."))), React.createElement("div", {
    className: "coll-hub",
    style: {
      borderTop: "1px solid var(--rule)",
      marginTop: 32
    }
  }, rows.map(([value, n], i) => React.createElement("div", {
    key: value,
    className: "country-row big",
    onClick: () => go("collection", {
      kind: singular,
      value
    })
  }, React.createElement("div", {
    className: "n"
  }, String(i + 1).padStart(2, "0")), React.createElement("div", {
    className: "t"
  }, value), React.createElement("div", {
    className: "bar"
  }, React.createElement("span", {
    className: "fill",
    style: {
      width: `${Math.max(6, n / max * 100)}%`
    }
  })), React.createElement("div", {
    className: "c"
  }, n, " ", n === 1 ? "studio" : "studios"), React.createElement("div", {
    className: "arr"
  }, "\u2192")))));
}
Object.assign(window, {
  COLLECTION_KINDS,
  collSlugify,
  collSlugToValue,
  collStudiosFor,
  collCopy,
  collComboStudios,
  collComboExists,
  collComboSlugToValue,
  collComboCopy,
  CollectionView,
  CollectionHubView
});
