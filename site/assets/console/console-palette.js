(() => {
  const tools = document.querySelector(".life-tools");
  if (!tools) return;
  const root = document.documentElement;
  const panel = tools.querySelector(".palette-panel"), toggle = tools.querySelector(".palette-toggle");
  const search = panel.querySelector('input[type="search"]');
  const groups = Array.from(panel.querySelectorAll(".palette-group"));
  const controls = new Map();
  for (const row of panel.querySelectorAll(".palette-row")) {
    const picker = row.querySelector('input[type="color"]');
    controls.set(picker.name, {picker, hex: row.querySelector(".palette-hex"), undo: row.querySelector(".palette-undo")});
  }

  const storageKey = "pechorin.console-frames.colors", legacyKey = "pechorin.console-frames.life-colors";
  let overrides = new Map(), storageWritable = true;

  function normalize(value) {
    if (typeof value !== "string") return null;
    const digits = value.trim().replace(/^#/, "").toLowerCase();
    if (!/^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(digits)) return null;
    return "#" + (digits.length <= 4 ? [...digits].map(digit => digit + digit).join("") : digits);
  }

  function readSaved() {
    try {
      const current = localStorage.getItem(storageKey);
      let saved;
      if (current === null) {
        const old = JSON.parse(localStorage.getItem(legacyKey));
        saved = {"life-inside": old?.inside, "life-outside": old?.outside, "life-contact": old?.contact};
      } else {
        saved = JSON.parse(current);
      }
      const valid = new Map();
      for (const [name, value] of Object.entries(saved || {})) {
        const color = normalize(value);
        if (color) valid.set(name, color);
      }
      return valid;
    } catch { return null; }
  }

  function apply(next, editing) {
    // The gallery also stores its navigation colors here. Each page edits its own controls.
    for (const name of controls.keys()) {
      const value = next.get(name);
      if (value === overrides.get(name)) continue;
      if (value) root.style.setProperty("--" + name, value);
      else root.style.removeProperty("--" + name);
    }
    overrides = next;
    // Read the cascade after applying overrides, including roles that inherit another color.
    const styles = getComputedStyle(root);
    let cellsChanged = false;
    for (const [name, field] of controls) {
      const value = normalize(styles.getPropertyValue("--" + name));
      if (name.startsWith("life-") && value !== field.value) cellsChanged = true;
      field.value = value;
    }
    for (const [name, {value, picker, hex, undo}] of controls) {
      const rgb = value.slice(0, 7), display = value.toUpperCase();
      if (picker.value !== rgb) picker.value = rgb;
      if (hex !== editing && hex.value !== display) hex.value = display;
      undo.disabled = !overrides.has(name);
    }
    if (cellsChanged) document.dispatchEvent(new Event("console-cell-colors-change"));
  }

  function change(edit, editing) {
    const next = (storageWritable && readSaved()) || new Map(overrides);
    edit(next);
    apply(next, editing);
    try {
      if (next.size) localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(next)));
      else localStorage.removeItem(storageKey);
      localStorage.removeItem(legacyKey);
      storageWritable = true;
    } catch { storageWritable = false; }
  }

  for (const [name, field] of controls) {
    const {picker, hex, undo} = field;
    function set(value, editing) {
      if (value && value !== field.value) change(next => next.set(name, value), editing);
    }
    // Native color pickers supply RGB. Keep the existing alpha for gradients and shadows.
    const fromPicker = () => set(picker.value + field.value.slice(7));
    picker.addEventListener("input", fromPicker);
    picker.addEventListener("change", fromPicker);
    hex.addEventListener("input", () => {
      const length = hex.value.trim().replace(/^#/, "").length;
      if (length === 6 || length === 8) set(normalize(hex.value), hex);
    });
    function finishHex() {
      set(normalize(hex.value));
      hex.value = field.value.toUpperCase();
    }
    hex.addEventListener("change", finishHex);
    hex.addEventListener("blur", finishHex);
    hex.addEventListener("keydown", event => { if (event.key === "Enter") hex.blur(); });
    undo.addEventListener("click", () => {
      change(next => next.delete(name));
      hex.focus({preventScroll: true});
    });
  }
  panel.querySelector(".palette-reset").addEventListener("click", () => change(next => {
    for (const name of controls.keys()) next.delete(name);
  }));
  window.addEventListener("storage", event => {
    if (event.key === null || event.key === storageKey || event.key === legacyKey) {
      const saved = readSaved();
      if (saved) apply(saved);
    }
  });

  const searchable = text => text.trim().toLowerCase().replace(/ё/g, "е");
  let expanded;
  search.addEventListener("input", () => {
    const query = searchable(search.value), words = query.split(/\s+/);
    if (query && !expanded) expanded = new Set(groups.filter(group => group.open));
    let any = false;
    for (const group of groups) {
      const title = group.querySelector("summary").textContent;
      let matched = false;
      for (const row of group.querySelectorAll(".palette-row")) {
        const text = searchable(title + " " + row.querySelector("label").textContent);
        row.hidden = !words.every(word => text.includes(word));
        if (!row.hidden) matched = true;
      }
      group.hidden = !matched;
      if (query) group.open = matched;
      else if (expanded) group.open = expanded.has(group);
      if (matched) any = true;
    }
    if (!query) expanded = null;
    panel.querySelector(".palette-empty").hidden = any;
    panel.querySelector(".palette-groups").scrollTop = 0;
  });

  function show(open) {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  }
  toggle.addEventListener("click", event => {
    show(panel.hidden);
    if (!panel.hidden && event.detail === 0) search.focus();
  });
  document.addEventListener("pointerdown", event => {
    if (!panel.hidden && !tools.contains(event.target)) show(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      show(false);
      toggle.focus({preventScroll: true});
    }
  });
  apply(readSaved() || new Map());
  tools.hidden = false;
})();
