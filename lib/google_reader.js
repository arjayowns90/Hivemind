// HiveMind Hidden Antigravity Reader (Google-only: Gemini Models + Claude and GPT models).
// SECURITY: Reads ONLY plain visible usage percentages and reset text from antigravity.google.com.
// NEVER reads, logs, or transmits cookies, auth headers, or credentials.
(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const normText = (s) => String(s || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();

  function isVisible(el) {
    if (!el || typeof el.getBoundingClientRect !== "function") return false;
    const style = window.getComputedStyle(el);
    if (!style || style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function getQuotaText() {
    const dialog = document.querySelector("[role='dialog']");
    if (dialog && /Models\s*&\s*Usage|Weekly\s+Limit|Gemini\s+Models/i.test(dialog.innerText || "")) {
      return dialog.innerText;
    }
    return document.body?.innerText || "";
  }

  function extractResetNear(chunk) {
    const m = chunk.match(/(?:fully\s+refresh|refreshes?|resets?)\s+(?:in\s+[^.\n]{2,45}|(?:at|on)\s+[^.\n]{2,40})/i);
    return m ? normText(m[0]).slice(0, 80) : null;
  }

  function parseRow(sectionChunk, rowStartRe, rowStopRe) {
    const m = sectionChunk.match(rowStartRe);
    if (!m) return null;
    const tail = sectionChunk.slice(m.index);
    const stop = rowStopRe ? tail.slice(m[0].length).match(rowStopRe) : null;
    const chunk = stop ? tail.slice(0, m[0].length + stop.index) : tail.slice(0, 220);
    const dirMatch = chunk.match(/\b(remaining|left|used)\b/i);
    if (!dirMatch) return null;
    const pm = chunk.match(/(\d{1,3}(?:\.\d+)?)\s*%/);
    if (!pm) return null;
    const val = Number(pm[1]);
    if (!Number.isFinite(val) || val < 0 || val > 100) return null;
    const dir = dirMatch[1].toLowerCase();
    const isRem = dir === "remaining" || dir === "left";
    return {
      rem: isRem ? val : Math.round((100 - val) * 10) / 10,
      used: isRem ? Math.round((100 - val) * 10) / 10 : val,
      reset: extractResetNear(chunk),
    };
  }

  function parseSection(fullText, headingRe, stopRe) {
    const m = fullText.match(headingRe);
    if (!m) return null;
    const tail = fullText.slice(m.index + m[0].length);
    const stop = stopRe ? tail.match(stopRe) : null;
    const section = stop ? tail.slice(0, stop.index) : tail.slice(0, 650);

    const wk = parseRow(
      section,
      /Weekly\s+Limit(?:\s+(?:Remaining|Used))?/i,
      /(?:Five|5)[\s-]*Hour\s+Limit|Claude\s+and\s+GPT|Gemini\s+Models/i
    );
    const fh = parseRow(
      section,
      /(?:Five|5)[\s-]*Hour\s+Limit(?:\s+(?:Remaining|Used))?/i,
      /Weekly\s+Limit|Claude\s+and\s+GPT|Gemini\s+Models|Send\s+feedback/i
    );
    if (!wk && !fh) return null;
    return {
      weekly_rem: wk ? wk.rem : undefined,
      weekly_used: wk ? wk.used : undefined,
      weekly_reset: wk?.reset || null,
      five_h_rem: fh ? fh.rem : undefined,
      five_h_used: fh ? fh.used : undefined,
      five_h_reset: fh?.reset || null,
    };
  }

  function parseAntigravityText(raw) {
    const text = normText(raw);
    if (!text) return null;
    const gemini = parseSection(
      text,
      /Gemini\s+Models/i,
      /Claude\s+and\s+GPT|Anthropic|OpenAI|Send\s+feedback/i
    );
    const gclaude = parseSection(
      text,
      /Claude\s+and\s+GPT(?:\s+models?)?/i,
      /Gemini\s+Models|Send\s+feedback|Manage\s+your\s+plan|Upgrade/i
    );
    if (!gemini && !gclaude) return null;
    return {
      ok: true,
      partial: !(gemini && gclaude),
      provider: "google",
      google_gemini: gemini,
      google_claude: gclaude,
      updated_at: Date.now(),
    };
  }

  function clickMatching(patterns) {
    const els = document.querySelectorAll("button, a, [role='button'], [role='tab'], [role='menuitem']");
    for (const pat of patterns) {
      for (const el of els) {
        if (!isVisible(el)) continue;
        const label = normText((el.innerText || "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("title") || ""));
        if (label && label.length <= 60 && pat.test(label)) {
          el.click();
          return true;
        }
      }
    }
    return false;
  }

  return (async () => {
    const host = (location.hostname || "").toLowerCase();
    if (host === "accounts.google.com") {
      return { ok: false, provider: "google", reason: "not_signed_in" };
    }
    if (host !== "antigravity.google.com") {
      return { ok: false, provider: "google", reason: `unexpected_host:${host}` };
    }

    const deadline = Date.now() + 14_000;
    let clickedSettings = false;
    let clickedModels = false;
    let partialBest = null;

    while (Date.now() < deadline) {
      const txt = getQuotaText();
      const parsed = parseAntigravityText(txt);
      if (parsed) {
        partialBest = parsed;
        if (!parsed.partial) return parsed;
      }
      if (/sign\s+in|choose\s+an\s+account/i.test(txt) && !/Weekly\s+Limit|Gemini\s+Models|Models\s*&\s*Usage/i.test(txt)) {
        return { ok: false, provider: "google", reason: "not_signed_in" };
      }
      if (!clickedSettings) {
        if (clickMatching([/^settings$/i, /\bsettings\b/i])) {
          clickedSettings = true;
          await sleep(700);
          continue;
        }
      }
      if (!clickedModels) {
        if (clickMatching([/^models$/i, /models\s*&\s*usage/i, /^usage$/i])) {
          clickedModels = true;
          await sleep(900);
          continue;
        }
      }
      await sleep(450);
    }

    return partialBest || { ok: false, provider: "google", reason: "usage_dom_not_found" };
  })();
})();
