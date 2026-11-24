/** Served at /static/app.css and /static/app.js (no inline styles or scripts, so the CSP can stay strict). */

export const css = /* css */ `
:root {
  --bg: #faf8f5; --surface: #ffffff; --text: #1f1d1a; --muted: #6b665e; --border: #e6e1d8;
  --accent: #8a4b2a; --accent-text: #ffffff; --danger: #a32222; --warn-bg: #fdf3e7;
  --sans: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --serif: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
  color-scheme: light dark;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #171614; --surface: #211f1c; --text: #ece8e1; --muted: #a39d93; --border: #36322d;
    --accent: #e0a37c; --accent-text: #1a1410; --danger: #ff8a80; --warn-bg: #3a2c17;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.6 var(--sans); -webkit-text-size-adjust: 100%; }
a { color: var(--accent); }
.site, main { max-width: 44rem; margin: 0 auto; padding: 0 1rem; }
.site { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem 1rem; padding-top: 1rem; padding-bottom: 1rem; }
.brand { font-family: var(--serif); font-size: 1.3rem; font-weight: 600; color: var(--text); text-decoration: none; }
.site nav { display: flex; gap: 1.1rem; }
.site nav a { color: var(--muted); text-decoration: none; }
.site nav a:hover { color: var(--text); }
main { padding-bottom: 4rem; }
h1 { font-family: var(--serif); font-weight: 600; font-size: 1.8rem; line-height: 1.25; margin: 1.25rem 0 1rem; overflow-wrap: anywhere; }
h2.section { font-size: .8rem; font-weight: 600; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); margin: 2.25rem 0 .75rem; }
.lede { color: var(--muted); margin-top: -.5rem; }

.card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 1rem 1.15rem; margin-bottom: .75rem; }
.card-head { display: flex; gap: .85rem; align-items: flex-start; }
.card-icon { font-size: 1.4rem; line-height: 1.6rem; }
.card-title { font-size: 1.05rem; margin: 0; overflow-wrap: anywhere; }
.card-title a { color: inherit; text-decoration: none; }
.card-title a:hover { text-decoration: underline; }
.meta { color: var(--muted); font-size: .9rem; margin: .15rem 0 0; }
.countdown { color: var(--text); font-weight: 600; }
.empty { color: var(--muted); font-style: italic; }
.more { margin-top: .5rem; }

.actions { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: .85rem; align-items: center; }
.actions form { margin: 0; }
.btn { display: inline-block; padding: .5rem .95rem; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-size: .92rem; line-height: 1.3; text-decoration: none; cursor: pointer; }
.btn:hover { border-color: var(--muted); }
.btn-primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
.btn-primary:hover { border-color: var(--accent); filter: brightness(1.08); }
.btn-danger { color: var(--danger); border-color: currentColor; }

.notice { background: var(--warn-bg); border-radius: 10px; padding: .75rem 1rem; margin: 1rem 0; }
.error { color: var(--danger); font-size: .9rem; margin: .35rem 0 0; }
.badge { display: inline-block; font-size: .75rem; font-weight: 600; padding: .05rem .5rem; border-radius: 999px; border: 1px solid currentColor; margin-left: .35rem; vertical-align: .1em; }
.badge-failed { color: var(--danger); }
.badge-sealed { color: var(--muted); }

.field { margin: 0 0 1.4rem; }
.field > label, legend { display: block; font-weight: 600; margin-bottom: .4rem; padding: 0; }
fieldset { border: 0; padding: 0; min-width: 0; }
input[type=text], input[type=datetime-local], textarea {
  width: 100%; padding: .65rem .8rem; border: 1px solid var(--border); border-radius: 8px;
  background: var(--surface); color: var(--text); font: inherit;
}
input:focus, textarea:focus { outline: 2px solid var(--accent); outline-offset: 1px; border-color: transparent; }
textarea { font-family: var(--serif); font-size: 1.08rem; line-height: 1.7; min-height: 18rem; resize: vertical; }
.hint { color: var(--muted); font-size: .85rem; margin: .35rem 0 0; }
.hint code { font-size: .8rem; }

.presets { display: grid; grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr)); gap: .5rem; }
.preset { position: relative; }
.preset input { position: absolute; opacity: 0; pointer-events: none; }
.preset span { display: block; height: 100%; padding: .55rem .75rem; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); cursor: pointer; font-weight: 600; }
.preset small { display: block; font-weight: 400; color: var(--muted); font-size: .8rem; }
.preset input:checked + span { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.preset input:focus-visible + span { outline: 2px solid var(--accent); outline-offset: 2px; }
.custom-date { margin-top: .85rem; }
.custom-date label { display: block; font-size: .9rem; color: var(--muted); margin-bottom: .3rem; }
.delivery:has(#preset-custom:not(:checked)) .custom-date input { opacity: .55; }
.check { display: flex; gap: .65rem; align-items: flex-start; cursor: pointer; }
.check input { margin-top: .35rem; width: 1.05rem; height: 1.05rem; accent-color: var(--accent); }

.letter { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 1.75rem 1.6rem; margin: 1rem 0; }
.letter h1 { margin-top: .25rem; }
.eyebrow { color: var(--muted); font-size: .85rem; letter-spacing: .02em; margin: 0; }
.letter-body { font-family: var(--serif); font-size: 1.1rem; line-height: 1.75; overflow-wrap: anywhere; }
.letter-body h1, .letter-body h2, .letter-body h3 { font-family: var(--serif); line-height: 1.3; }
.letter-body blockquote { margin: 1rem 0; padding: .1rem 1rem; border-left: 3px solid var(--border); color: var(--muted); }
.letter-body pre { background: var(--bg); padding: .75rem 1rem; border-radius: 8px; overflow-x: auto; font-size: .9rem; }
.letter-body code { font-size: .9em; }
.letter-body hr { border: 0; border-top: 1px solid var(--border); margin: 1.5rem 0; }

.sealed { text-align: center; padding: 2.5rem 1.25rem; }
.sealed .big { font-size: 3rem; line-height: 1; }
.sealed .actions { justify-content: center; }

@media (max-width: 32rem) {
  h1 { font-size: 1.5rem; }
  .letter { padding: 1.25rem 1rem; }
  .card { padding: .9rem; }
}
`;

/** Picking a custom date selects the "Custom" preset. Everything works without this script too. */
export const js = /* js */ `
document.addEventListener("input", function (event) {
  if (event.target && event.target.id === "deliver_at") {
    var custom = document.getElementById("preset-custom");
    if (custom) custom.checked = true;
  }
});
`;
