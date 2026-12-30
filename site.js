(() => {
  "use strict";

  document.documentElement.classList.add("js");

  const NOTE_MS = 2 * 1000;
  const TIMEOUT_MS = 8 * 1000;
  const CACHE_MS = 10 * 60 * 1000;
  const FILE_TYPES = /\.(3gx|cia|3dsx|firm)$/i;
  const TEXTS = {
    ja: {
      copied: "コピーしました",
      notCopied: "コピーできません",
      qr: (name) => `${name} の QR コード`,
      scanWithFbi: "FBI の Remote Install → Scan QR Code で読み取ると、3DS に入ります",
      scanWithPhone: "スマホで読み取ると、ダウンロードできます",
      comma: "、",
      open: "（",
      close: "）",
    },
    en: {
      copied: "Copied",
      notCopied: "Couldn't copy",
      qr: (name) => `QR code for ${name}`,
      scanWithFbi: "Scan with FBI on your 3DS to install it (Remote Install → Scan QR Code)",
      scanWithPhone: "Scan with your phone to download",
      comma: ", ",
      open: " (",
      close: ")",
    },
  };

  const lang = document.documentElement.lang;
  const texts = TEXTS[lang];

  const all = (selector) => Array.from(document.querySelectorAll(selector));
  const isText = (value) => typeof value === "string" && value !== "";
  const attempt = (action) => {
    try {
      return action();
    } catch (error) {
      return null;
    }
  };

  const notes = new Map();

  function showNote(button, message) {
    const label = button.querySelector("[data-label]") || button;
    const note = notes.get(button) || { text: label.textContent };
    if (note.timer) clearTimeout(note.timer);
    else button.style.minWidth = getComputedStyle(button).width;
    button.classList.add("noted");
    label.textContent = message;
    note.timer = setTimeout(() => {
      label.textContent = note.text;
      button.style.minWidth = "";
      button.classList.remove("noted");
      notes.delete(button);
    }, NOTE_MS);
    notes.set(button, note);
  }

  function copyWithTextarea(text) {
    const focused = document.activeElement;
    const area = document.createElement("textarea");
    area.value = text;
    area.readOnly = true;
    area.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
    document.body.append(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const copied = attempt(() => document.execCommand("copy"));
    area.remove();
    if (focused) focused.focus();
    return copied;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (error) {
      return copyWithTextarea(text);
    }
  }

  async function copy(button) {
    const file = button.closest(".file");
    if (await copyText(button.dataset.copy || file.querySelector(".btn.main").href)) {
      showNote(button, texts.copied);
      return;
    }
    showNote(button, texts.notCopied);
    const url = file && file.querySelector(".url");
    if (url) getSelection().selectAllChildren(url);
  }

  all("[data-copy]").forEach((button) => button.setAttribute("aria-live", "polite"));
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-copy]");
    if (button) copy(button);
  });

  const main = document.querySelector("main[data-repo]");
  if (!main) return;

  const repo = main.dataset.repo;
  const cacheKey = `release:${repo}`;
  const upper = main.querySelector(".upper");
  const nav = main.querySelector(".pick");
  const template = main.querySelector(".file").cloneNode(true);
  const knownIds = all(".file").map((file) => file.id);

  function qrImage(text) {
    const { size, modules } = encodeQr(text);
    const full = size + 8;
    let path = "";
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let end = x;
        while (modules[y][end]) end++;
        if (end > x) path += `M${x} ${y}h${end - x}v1H${x}z`;
        x = end;
      }
    }
    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${full} ${full}" shape-rendering="crispEdges">`,
      `<path fill="#fff" d="M-4-4h${full}v${full}h-${full}z"/>`,
      `<path fill="#000" d="${path}"/></svg>`,
    ].join("");
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }

  function showQr(file) {
    const image = file.querySelector(".qr");
    if (!image || image.hasAttribute("src")) return;
    const source = attempt(() => qrImage(file.querySelector(".btn.main").href));
    if (source) image.src = source;
    else image.closest("figure").hidden = true;
  }

  function select(id) {
    const files = all(".file");
    const chosen = files.find((file) => file.id === id) || files[0];
    const topic = knownIds.includes(chosen.id) ? chosen.id : "other";
    files.forEach((file) => {
      file.hidden = file !== chosen;
    });
    all(".pick a").forEach((link) => {
      if (link.hash === `#${chosen.id}`) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    });
    all("[data-for]").forEach((part) => {
      part.hidden = !part.dataset.for.split(/\s+/).includes(topic);
    });
    showQr(chosen);
  }

  function selectFromHash() {
    select(location.hash.slice(1));
  }

  nav.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link || event.button !== 0) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    select(link.hash.slice(1));
    history.replaceState(null, "", link.hash);
    if (upper.getBoundingClientRect().top < 0) {
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      upper.scrollIntoView({ behavior: still ? "instant" : "smooth" });
    }
  });
  window.addEventListener("hashchange", selectFromHash);
  selectFromHash();

  function toRelease(data) {
    const [version] = /v\d[\w.-]*/.exec(data.name) || [data.tag_name];
    const files = data.assets.map(({ name, size }) => ({ name, size }));
    return { version, date: data.published_at, files };
  }

  function isRelease({ version, date, files }) {
    return (
      isText(version) &&
      isText(date) &&
      !Number.isNaN(Date.parse(date)) &&
      files.every(({ name, size }) => isText(name) && Number.isFinite(size))
    );
  }

  function readCache() {
    return attempt(() => {
      const cache = JSON.parse(localStorage.getItem(cacheKey));
      const age = Date.now() - cache.time;
      return age >= 0 && age <= CACHE_MS && isRelease(cache) ? cache : null;
    });
  }

  function writeCache(release) {
    attempt(() => localStorage.setItem(cacheKey, JSON.stringify({ time: Date.now(), ...release })));
  }

  async function fetchRelease() {
    let timer;
    try {
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const release = toRelease(await response.json());
      if (!isRelease(release)) return null;
      writeCache(release);
      return release;
    } catch (error) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function dateText(date) {
    const day = new Date(date).toLocaleDateString(lang, {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    return texts.open + day + texts.close;
  }

  function sizeText(bytes) {
    const kib = bytes / 1024;
    return kib < 1024 ? `${Math.round(kib)} KB` : `${(kib / 1024).toFixed(1)} MB`;
  }

  function freeId(name) {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    let id = base;
    for (let n = 2; document.getElementById(id); n++) id = `${base}-${n}`;
    return id;
  }

  function addFile(name) {
    const url = `https://github.com/${repo}/releases/latest/download/${encodeURIComponent(name)}`;
    const file = template.cloneNode(true);
    const part = (selector) => file.querySelector(selector);
    const info = part("[data-info]");
    file.id = freeId(name);
    file.dataset.file = name;
    part("h2").textContent = name;
    part(".name").textContent = name + texts.open;
    part(".name").append(info, texts.close);
    part(".btn.main").href = url;
    part(".url").textContent = url;
    part(".qr").alt = texts.qr(name);
    part("figcaption").textContent = /\.cia$/i.test(name)
      ? texts.scanWithFbi
      : texts.scanWithPhone;
    upper.append(file);

    const link = document.createElement("a");
    link.href = `#${file.id}`;
    link.textContent = name;
    const item = document.createElement("li");
    item.append(link);
    nav.querySelector("ul").append(item);
  }

  function nameByVersion(file, version, names) {
    const { prefix } = file.dataset;
    const type = file.dataset.file.slice(file.dataset.file.lastIndexOf("."));
    const name = names.find((each) => each.startsWith(prefix) && each.endsWith(type));
    if (!name) return;
    const url = `https://github.com/${repo}/releases/download/${version}/${name}`;
    const info = file.querySelector("[data-info]");
    file.dataset.file = name;
    file.querySelector(".name").textContent = name + texts.open;
    file.querySelector(".name").append(info, texts.close);
    file.querySelector(".btn.main").href = url;
    file.querySelector(".url").textContent = url;
  }

  function removeFile(file) {
    all(".pick a")
      .filter((link) => link.hash === `#${file.id}`)
      .forEach((link) => link.closest("li").remove());
    file.remove();
  }

  function showRelease({ version, date, files }) {
    const sizes = new Map(files.map(({ name, size }) => [name, size]));
    all(".file[data-prefix]").forEach((file) => nameByVersion(file, version, [...sizes.keys()]));
    const listed = all(".file").map((file) => file.dataset.file);
    files
      .filter(({ name }) => FILE_TYPES.test(name) && !listed.includes(name))
      .forEach(({ name }) => addFile(name));

    const isReleased = (file) => sizes.has(file.dataset.file);
    const released = all(".file").filter(isReleased);
    if (released.length > 0) {
      all(".file").filter((file) => !isReleased(file)).forEach(removeFile);
    }
    nav.hidden = all(".file").length < 2;

    all("[data-version]").forEach((part) => {
      part.textContent = version;
    });
    all("[data-date]").forEach((part) => {
      part.textContent = dateText(date);
    });
    released.forEach((file) => {
      const size = sizeText(sizes.get(file.dataset.file));
      file.querySelector("[data-info]").textContent = version + texts.comma + size;
    });
    selectFromHash();
  }

  const cached = readCache();
  if (cached) {
    showRelease(cached);
  } else {
    fetchRelease().then((release) => {
      if (release) showRelease(release);
    });
  }
})();
