// Open Animate website script. No libraries, no tracking.
// Links and settings live in SITE below.

const SITE = {
  version: "0.2.0",
  // GitHub repository that holds the releases (owner/name).
  repo: "open-animate/open-animate",
  // Stable file names attached to every GitHub release, so these links never change.
  files: {
    windows: "OpenAnimate-Setup.exe",
    mac: "OpenAnimate-Mac.dmg",
    linux: "OpenAnimate-x86_64.AppImage",
  },
  kofi: "https://ko-fi.com/openanimate",
  // GitHub Sponsors page. Leave empty until it exists: everything marked data-needs="sponsors" then hides.
  sponsors: "",
  // Discord server. Empty hides every Discord link (data-needs="discord") and shows the wording without it
  // (data-without="discord"). The server's invite: https://discord.gg/hTf7YXCNN
  discord: "",
  // Store pages for the paid supporter version. Empty until a page exists: everything marked
  // data-needs="steam", "msstore" or "store" (either one) stays hidden without its link.
  steam: "",
  msstore: "",
  // The forms Worker (dev/forms-worker) that emails reports and ideas to support@.
  // Leave empty until it is deployed: the forms then say they aren't connected yet.
  formsWorker: "https://forms.openanimate.org",
  // Turnstile spam check site key (public). Leave empty to skip the check.
  turnstile: "0x4AAAAAAG1hHIqEYo16yQAb",
};

const latestFile = (os) =>
  `https://github.com/${SITE.repo}/releases/latest/download/${SITE.files[os]}`;

function detectOS() {
  const ua = navigator.userAgent;
  const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
  if (/Android|iPhone|iPad|iPod/i.test(ua) || (/Mac/.test(platform) && navigator.maxTouchPoints > 1)) return "phone";
  if (/Win/i.test(platform) || /Windows/i.test(ua)) return "windows";
  if (/Mac/i.test(platform) || /Macintosh/i.test(ua)) return "mac";
  if (/Linux|X11|CrOS/i.test(platform + ua)) return "linux";
  return "windows";
}

document.documentElement.dataset.os = detectOS();

// ---------- Mobile menu ----------
document.querySelectorAll(".menu-button").forEach((btn) => {
  btn.addEventListener("click", () => {
    const nav = btn.closest(".nav");
    const open = nav.classList.toggle("open");
    btn.setAttribute("aria-expanded", String(open));
  });
});

// ---------- Main download button (Home) ----------
document.querySelectorAll("[data-download-main]").forEach((btn) => {
  const os = document.documentElement.dataset.os;
  const label = btn.querySelector("span") || btn;
  if (os === "linux") {
    label.textContent = "Download for Linux";
    btn.href = "thanks.html?os=linux";
  } else if (os === "mac") {
    label.textContent = "Download for Mac";
    btn.href = "thanks.html?os=mac";
    const note = document.querySelector("[data-mac-note]");
    if (note) note.hidden = false;
  }
});

// ---------- Phones: send the link to a computer ----------
document.querySelectorAll("[data-share]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const data = {
      title: "Open Animate",
      text: "Free 2D animation app for Windows, Mac and Linux",
      url: location.origin + location.pathname.replace(/[^/]*$/, ""),
    };
    try {
      if (navigator.share) await navigator.share(data);
      else {
        await navigator.clipboard.writeText(data.url);
        btn.textContent = "Link copied";
      }
    } catch (_) { /* the visitor closed the share menu */ }
  });
});

// ---------- Ko-fi amount picker ----------
document.querySelectorAll("[data-kofi]").forEach((box) => {
  let amount = "5";
  let monthly = box.dataset.kofi !== "once";
  const go = box.querySelector("[data-kofi-go]");
  const update = () => {
    const what = amount === "other" ? "Choose an amount" : `Give $${amount}`;
    go.textContent = amount === "other" ? "Choose on Ko-fi" : monthly ? `${what} a month` : `${what} on Ko-fi`;
    go.href = SITE.kofi;
  };
  box.querySelectorAll("[data-amount]").forEach((b) =>
    b.addEventListener("click", () => {
      amount = b.dataset.amount;
      box.querySelectorAll("[data-amount]").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
      update();
    }));
  box.querySelectorAll("[data-period]").forEach((b) =>
    b.addEventListener("click", () => {
      monthly = b.dataset.period === "monthly";
      box.querySelectorAll("[data-period]").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
      update();
    }));
  update();
});

// Hide anything that needs a link SITE doesn't have yet.
SITE.store = SITE.steam || SITE.msstore;
document.querySelectorAll("[data-needs]").forEach((el) => {
  el.hidden = !el.dataset.needs.split(" ").every((need) => SITE[need]);
});
document.querySelectorAll("[data-without]").forEach((el) => { el.hidden = !!SITE[el.dataset.without]; });

document.querySelectorAll("[data-link=kofi]").forEach((a) => (a.href = SITE.kofi));
document.querySelectorAll("[data-link=sponsors]").forEach((a) => (a.href = SITE.sponsors));
document.querySelectorAll("[data-link=discord]").forEach((a) => (a.href = SITE.discord));
document.querySelectorAll("[data-link=steam]").forEach((a) => (a.href = SITE.steam));
document.querySelectorAll("[data-link=msstore]").forEach((a) => (a.href = SITE.msstore));
document.querySelectorAll("[data-file]").forEach((a) => (a.href = latestFile(a.dataset.file)));

// ---------- Thank-you page: start the download ----------
const thanks = document.querySelector("[data-thanks]");
if (thanks) {
  const asked = new URLSearchParams(location.search).get("os");
  const os = Object.hasOwn(SITE.files, asked) ? asked : "windows";
  thanks.querySelectorAll("[data-for-os]").forEach((el) => (el.hidden = el.dataset.forOs !== os));
  const url = latestFile(os);
  thanks.querySelectorAll("[data-direct]").forEach((a) => (a.href = url));
  // Only start a download when someone arrived from a download button.
  if (new URLSearchParams(location.search).has("os")) setTimeout(() => (location.href = url), 1200);
}

// ---------- Forms: sent to the forms Worker, which emails them to support@ ----------
document.querySelectorAll("form[data-form]").forEach((form) => {
  const kind = form.dataset.form;
  const drop = form.querySelector(".drop");
  if (drop) {
    const input = drop.querySelector("input");
    const label = drop.querySelector("[data-drop-label]");
    const show = () => {
      if (input.files.length) label.textContent = [...input.files].map((f) => f.name).join(", ");
    };
    input.addEventListener("change", show);
    // Files dragged onto the box (the app's bug report zip from File Explorer) go into it, added to any there.
    ["dragenter", "dragover"].forEach((type) => drop.addEventListener(type, (e) => {
      e.preventDefault();
      drop.classList.add("dragging");
    }));
    ["dragleave", "drop"].forEach((type) => drop.addEventListener(type, () => drop.classList.remove("dragging")));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      const all = new DataTransfer();
      [...input.files, ...e.dataTransfer.files].forEach((f) => all.items.add(f));
      input.files = all.files;
      show();
    });
  }
  // A hidden box people never see; bots fill it in and the Worker ignores them.
  form.insertAdjacentHTML("afterbegin",
    '<div class="trap" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div>');
  const sendRow = form.querySelector(".send-row");
  const error = document.createElement("p");
  error.className = "form-error";
  error.setAttribute("role", "alert");
  error.hidden = true;
  sendRow.after(error);
  if (SITE.formsWorker && SITE.turnstile) {
    const box = document.createElement("div");
    box.className = "cf-turnstile";
    box.dataset.sitekey = SITE.turnstile;
    box.dataset.theme = "dark";
    box.dataset.size = "flexible";
    sendRow.before(box);
    if (!document.querySelector("script[data-turnstile]")) {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
      s.async = true; s.defer = true; s.dataset.turnstile = "";
      document.head.append(s);
    }
  }
  const showError = (msg) => { error.textContent = msg; error.hidden = false; };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const done = form.querySelector(".form-done");
    const button = form.querySelector("button[type=submit]");
    error.hidden = true;
    if (!SITE.formsWorker) {
      showError("This form isn't connected yet. It goes live with the first release.");
      return;
    }
    button.disabled = true;
    try {
      const res = await fetch(`${SITE.formsWorker.replace(/\/+$/, "")}/${kind}`, { method: "POST", body: new FormData(form) });
      const answer = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(answer.message || "Sending failed. Please try again in a moment.");
      [...form.children].forEach((c) => { if (c !== done) c.hidden = true; });
      done.hidden = false;
      done.focus();
    } catch (err) {
      showError(err instanceof TypeError ? "Sending failed. Please check your connection and try again." : err.message);
      if (window.turnstile) window.turnstile.reset();
    } finally {
      button.disabled = false;
    }
  });
});

// Pre-fill the bug form from the app (Help › Report a Bug opens report.html?version=…&os=…&gpu=…)
const details = document.querySelector("[data-app-details]");
if (details) {
  const q = new URLSearchParams(location.search);
  const parts = ["version", "os", "gpu"].filter((k) => q.get(k)).map((k) => q.get(k));
  if (parts.length) {
    details.hidden = false;
    details.querySelector("span").textContent = parts.join("  ·  ");
    details.querySelector("input").value = parts.join(" | ");
  }
  // Help › Report a Bug made a zip (…&zip=1): say where it is, and name it on the upload box.
  const zipNote = document.querySelector("[data-app-zip]");
  if (zipNote && q.get("zip") === "1") {
    zipNote.hidden = false;
    const label = document.querySelector("[data-drop-label]");
    if (label) label.textContent = "Drop the bug report zip here";
  }
}

// ---------- Releases: newest entries from GitHub, the page's own copy as fallback ----------
const releaseList = document.querySelector("[data-releases]");
if (releaseList) {
  fetch(`https://api.github.com/repos/${SITE.repo}/releases?per_page=20`)
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((list) => {
      if (!Array.isArray(list) || !list.length) return;
      const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
      const date = (d) => new Date(d).toLocaleDateString(undefined, { month: "long", year: "numeric" });
      // One button for each system, as the latest version has; the checksums are on GitHub.
      const systems = [["windows", "Windows"], ["mac", "Mac"], ["linux", "Linux"]];
      const assets = (r) => systems.map(([os, name]) => {
        const a = r.assets.find((x) => x.name === SITE.files[os]);
        return a ? `<a class="btn btn-dark btn-small btn-square" href="${esc(a.browser_download_url)}"><span class="visually-hidden">Download ${esc(r.tag_name)} for </span>${name}</a>` : "";
      }).join("");
      // The notes' first paragraph as plain text: GitHub's formatting isn't shown here, so its marks are taken off.
      const intro = (body) => {
        const first = String(body || "").replace(/\r/g, "").replace(/<[^>]*>/g, "").split(/\n\s*\n/)
          .map((s) => s.trim()).find((s) => s && !/^(#|[-*] |\d+\. |```|---)/.test(s));
        return (first || "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|`/g, "").replace(/\s+/g, " ");
      };
      const older = list.slice(1).map((r) => `
        <details><summary><span class="v">${esc(r.tag_name)}${r.prerelease ? ' <span class="tag tag-beta">Beta</span>' : ""}</span>
        <span class="date dim">${date(r.published_at)}</span><span class="sum muted">${esc(r.name || "")}</span></summary>
        <div class="body"><p>${esc(intro(r.body))}</p><div class="downloads">${assets(r)}</div><a class="link-arrow" href="${esc(r.html_url)}">Full notes on GitHub</a></div></details>`).join("");
      const olderBox = releaseList.querySelector("[data-older]");
      if (older && olderBox) olderBox.innerHTML = older;
    })
    .catch(() => { /* keep the copy written into the page */ });
}

// ---------- Squiggles: scroll lean and page-open wobble ----------
// While the page scrolls, each squiggle leans back against the movement right away, by an
// amount that follows the scroll speed; when scrolling stops it springs home and carries on
// with its slow idle float. When a page opens they wobble (the settings below). Off when the
// visitor prefers less motion.
const squiggles = [...document.querySelectorAll(".sq")];
if (squiggles.length && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  // The page-open wobble. A: up/down px, X: sideways px, R: tilt in degrees, S: grow/shrink,
  // Q: squash and stretch, hz: swings a second, T: length in ms, p: how fast it fades,
  // phase "sin" starts still and swings out, "cos" starts pushed away and swings back,
  // stagger: ms between squiggles, dir "alt" alternates directions, "same" moves them together,
  // env "exp" fades fast with a long tail, fig8 moves sideways twice as fast as up/down.
  // "Lazy settle": one slow, soft swing that settles gently.
  const wob = { A: 10, X: 0, R: 0, S: 0, Q: 0.015, hz: 1.0, T: 1100, p: 1.8, phase: "sin", stagger: 0, dir: "alt", env: "pow", fig8: false };

  // [how far it leans per px/s of scrolling, stiffness, damping]: a little different each
  const feel = { "sq-left": [0.008, 1100, 46], "sq-right": [0.011, 850, 38], "sq-top": [0.014, 650, 30] };
  const state = squiggles.map((el) => {
    const kind = ["sq-left", "sq-right", "sq-top", "sq-phone"].find((k) => el.classList.contains(k));
    const [lean, k, c] = feel[kind] || feel["sq-left"];
    // its place in the wobble: sets direction, size, speed and stagger (the phone one acts as the first)
    const i = { "sq-left": 0, "sq-right": 1, "sq-top": 2 }[kind] ?? 0;
    return { el, lean, k, c, i, y: 0, v: 0 };
  });
  let lastY = scrollY, lastT = 0, speed = 0, running = false, wobbleStart = -1e9;
  const step = (t) => {
    const dt = lastT ? Math.min(0.033, (t - lastT) / 1000) : 0.016;
    lastT = t;
    const dy = scrollY - lastY;
    lastY = scrollY;
    speed += (dy / dt - speed) * Math.min(1, dt / 0.025);   // scroll speed, lightly smoothed
    let moving = Math.abs(speed) > 5;
    state.forEach((s) => {
      const i = s.i;
      const target = Math.max(-45, Math.min(45, speed * s.lean));
      s.v += (s.k * (target - s.y) - s.c * s.v) * dt;     // follow the lean on a quick spring
      s.y += s.v * dt;
      // the page-open wobble for this squiggle
      const tl = t - wobbleStart - i * wob.stagger;
      let n = 0, nx = 0;
      if (tl < 0) { n = nx = wob.phase === "cos" ? 1 : 0; moving = true; }
      else if (tl < wob.T) {
        const w = tl / wob.T;
        const env = wob.env === "exp" ? Math.exp(-4 * w) * (1 - w) : (1 - w) ** wob.p;
        const ph = 2 * Math.PI * wob.hz * (1 - 0.07 * i) * tl / 1000;
        n = env * (wob.phase === "cos" ? Math.cos(ph) : Math.sin(ph));
        nx = wob.fig8 ? env * Math.sin(2 * ph) : n;
        moving = true;
      }
      const sign = wob.dir === "same" ? 1 : i % 2 ? -1 : 1, size = 1 + 0.25 * i;
      const st = s.el.style;
      st.setProperty("--bob", (s.y + sign * wob.A * size * n).toFixed(2));
      st.setProperty("--wx", (sign * wob.X * size * nx).toFixed(2));
      st.setProperty("--wr", (sign * wob.R * n).toFixed(3));
      st.setProperty("--scx", (1 + wob.S * n - wob.Q * n).toFixed(4));
      st.setProperty("--scy", (1 + wob.S * n + wob.Q * n).toFixed(4));
      if (Math.abs(s.y) > 0.05 || Math.abs(s.v) > 0.5) moving = true;
    });
    if (moving) requestAnimationFrame(step);
    else { running = false; lastT = 0; speed = 0; }
  };
  const start = () => { if (!running) { running = true; requestAnimationFrame(step); } };
  addEventListener("scroll", start, { passive: true });
  const wobble = () => { wobbleStart = performance.now(); start(); };
  wobble();
  addEventListener("pageshow", (e) => { if (e.persisted) wobble(); });   // back/forward from cache
}

// ---------- Quick answers: folded by default, but a link to one (support.html#blender) opens it ----------
function openLinkedAnswer() {
  const id = decodeURIComponent(location.hash.slice(1));
  const card = id && document.getElementById(id);
  if (card && card.tagName === "DETAILS") card.open = true;
}
openLinkedAnswer();
window.addEventListener("hashchange", openLinkedAnswer);
