/** Harbour painting and chart. Only the seed preview needs a canvas. */
export const CSS = /* css */`
.fm-root {
  --brass:#e6b66d; --cream:#fff1cf; --ink:#142c30;
  --display:Cinzel,Georgia,serif;
  position:fixed; inset:0; z-index:400; display:flex; overflow:auto;
  color:var(--cream); font:500 17px/1.2 'Alegreya Sans',system-ui,sans-serif;
  background:linear-gradient(90deg,#04161cf5 0%,#061b22df 21%,#04151c95 33%,transparent 54%),
    #0a232c url('/assets/menu/corsair-haven.webp') center / cover no-repeat;
  transition:opacity .5s;
}
.fm-root[data-hidden] {opacity:0;pointer-events:none}
.fm-root * {box-sizing:border-box}
.fm-root button, .fm-seg label {cursor:pointer;transition:filter .16s,background-color .16s,transform .16s}
.fm-root button:hover,.fm-seg label:hover {filter:brightness(1.13)}
.fm-root button:active {transform:scale(.985)}
.fm-root :focus-visible,.fm-seg input:focus-visible+label {outline:2px solid #fff1be;outline-offset:3px}
.fm-stage {width:clamp(344px,29vw,426px);margin:auto 0 auto clamp(38px,6vw,124px);padding:30px 0;text-align:center}
.fm-brand {text-shadow:0 2px 2px #060f12,0 4px 14px #080d0fc9;margin-bottom:clamp(24px,4vh,50px)}
.fm-brand img {width:clamp(60px,10vh,100px);height:auto;display:block;margin:auto}
.fm-brand h1 {font:800 clamp(74px,6.48vw,96px)/.96 var(--display);text-transform:uppercase;letter-spacing:-.035em;margin:6px 0 14px}
.fm-brand h1 span {display:flex;align-items:center;gap:14px;letter-spacing:.18em;font-size:.61em;color:var(--brass);text-indent:.18em;margin-top:3px}
.fm-brand h1 span::before,.fm-brand h1 span::after {content:'';height:7px;flex:1;background:var(--brass);clip-path:polygon(0 50%,90% 36%,95% 0,100% 50%,95% 100%,90% 64%)}
.fm-brand h1 span::after {transform:rotate(180deg)}
.fm-era,.fm-quality legend,.fm-fields label {font-size:13px;text-transform:uppercase;font-weight:700;letter-spacing:.16em}
.fm-era {letter-spacing:.24em;font-size:14px}
.fm-era b {color:var(--brass);margin:0 5px}
.fm-chart {
  display:grid;grid-template-columns:minmax(0,1fr) 39%;gap:16px;align-items:center;text-align:left;
  background:linear-gradient(105deg,#fff2cf,#e6c48c);color:var(--ink);
  border:1px solid #ffd794;padding:17px 18px;margin-bottom:20px;
  outline:1px solid #926b37;outline-offset:-6px;box-shadow:0 4px 12px #0005;
  clip-path:polygon(0 3%,2% 0,98% 0,100% 3%,100% 97%,98% 100%,2% 100%,0 97%);
}
.fm-fields {display:grid;gap:3px;min-width:0}
.fm-fields label {color:#694224;font-size:12px;letter-spacing:.125em}
.fm-fields label:nth-of-type(2) {margin-top:7px}
.fm-fields input {
  width:100%;min-width:0;font:600 18px Georgia,serif;color:var(--ink);background:#fffbdf42;
  border:none;border-bottom:1px solid #996c3c;padding:7px 5px;appearance:textfield;border-radius:0;
}
.fm-fields input:focus-visible,#fm-reroll:focus-visible {outline:2px solid #116164;outline-offset:0}
.fm-fields input::-webkit-inner-spin-button {appearance:none}
.fm-fields input::placeholder {color:#384443;opacity:1}
.fm-seedrow {display:flex;gap:6px}
#fm-reroll {background:#19464a;color:#fff0bc;border:1px solid #203339;display:grid;place-items:center;min-width:40px;border-radius:3px}
#fm-reroll svg {width:21px}
#fm-reroll[data-spin] svg {animation:turn .46s ease-out}
@keyframes turn {to{transform:rotate(360deg)}}
#fm-seedmap {width:100%;height:auto;aspect-ratio:1;display:block;border:1px solid #543a23;outline:1px solid #926b37;outline-offset:2px;background:#447479}
.fm-choice {
  width:100%;position:relative;background:linear-gradient(#19454b,#0b2930);border:1px solid var(--brass);
  box-shadow:inset 0 0 0 3px #0e262b,inset 0 0 0 4px #e7b7676b,0 4px 14px #0004;
  color:var(--cream);font:600 clamp(16px,1.34vw,20px) var(--display);letter-spacing:.025em;
  padding:0 40px;height:clamp(52px,6.7vh,62px);border-radius:4px;display:grid;place-items:center;
}
.fm-choice svg {fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round;stroke-width:1.8;width:27px;position:absolute;left:5%}
.fm-choice::after {content:'◆';font-size:10px;position:absolute;right:7%}
#fm-new {color:#312313;background:linear-gradient(#ffe2a0,#e4a851);font-weight:800;box-shadow:inset 0 0 0 3px #efbd73,inset 0 0 0 4px #996029,0 4px 14px #0004;margin-bottom:12px}
.fm-quality {padding:0;border:0;margin:clamp(20px,3.4vh,42px) 0 0;min-width:0;text-shadow:0 1px 3px #031519}
.fm-quality legend {margin:auto auto 9px}
.fm-seg {display:flex;position:relative;background:#0c2329eb;border:1px solid #bd9f68;border-radius:4px;padding:3px}
.fm-seg input {opacity:0;position:absolute;width:1px;height:1px}
.fm-seg label {flex:1;line-height:36px;font-weight:700;border-radius:2px}
.fm-seg label:hover {background-color:#22454a}
.fm-seg input:checked+label {background:#ebc280;color:#192a28;text-shadow:none}
#fm-qnote {margin:8px 0 0;font-size:14px;min-height:2.4em;color:#f0dfc9}
.fm-load,#fm-apply-txt,.fm-root:not([data-phase="choose"]) .fm-choose {display:none}
.fm-root[data-phase="loading"] .fm-load,.fm-root[data-phase="applying"] #fm-apply-txt {display:block}
.fm-load {background:#09242bec;border:1px solid #b08854;padding:24px;border-radius:4px}
.fm-load .fm-era,.fm-load dt {color:var(--brass)}
.fm-load h2 {font:600 26px var(--display);margin:10px 0;overflow-wrap:anywhere}
.fm-bar {height:4px;background:#fff2;margin:24px 0 10px}
.fm-bar i {height:100%;display:block;background:var(--brass)}
.fm-status {display:flex;justify-content:space-between;gap:6px}
.fm-load dl {display:grid;grid-template-columns:1fr 2fr;gap:7px;text-align:left;padding:16px 0;border-block:1px solid #bd9f6859}
.fm-load dd,.fm-load p {margin:0}
@media(max-height:760px) and (min-width:701px){
  .fm-stage{width:350px;padding:15px 0}
  .fm-brand{margin-bottom:18px}
  .fm-brand img{width:52px}
  .fm-brand h1{font-size:66px;margin:2px 0 10px}
  .fm-chart{margin-bottom:14px}
  .fm-quality{margin-top:18px}
  .fm-load{padding:16px}
}
@media(max-width:1050px){
  .fm-root{background-position:64% center;background-image:linear-gradient(90deg,#031519ed,#03151995 40%,transparent 74%),url('/assets/menu/corsair-haven.webp')}
}
@media(max-width:700px){
  .fm-root{background-position:70% center;background-image:linear-gradient(#04151c30,#04151c6e 32%,#04151cf0 75%),url('/assets/menu/corsair-haven.webp')}
  .fm-stage{width:min(90%,372px);margin:auto;padding:20px 0}
  .fm-brand{margin-bottom:clamp(42px,16vh,190px)}
  .fm-brand h1{font-size:clamp(56px,17vw,76px)}
  .fm-brand img{width:54px}
  .fm-chart{gap:12px;padding:16px}
  .fm-fields input{font-size:16px}
  .fm-choice{font-size:15px}
  .fm-choice svg{width:22px}
  .fm-era{letter-spacing:.14em}
}
@media(prefers-reduced-motion:reduce){
  .fm-root,.fm-root *{animation:none!important;transition:none!important}
}
`;

export function injectStyles() {
  if (document.getElementById('fm-menu-styles')) return;
  const el = document.createElement('style');
  el.id = 'fm-menu-styles';
  el.textContent = CSS;
  document.head.appendChild(el);
}
