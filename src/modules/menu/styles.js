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
.fm-pair {display:grid;grid-template-columns:1fr 1fr;gap:12px}
.fm-pair .fm-choice {padding:0 10px 0 42px;font-size:clamp(15px,1.1vw,17px);white-space:nowrap}
.fm-pair .fm-choice svg {left:14px;width:24px}
.fm-pair .fm-choice::after {content:none}
.fm-last {
  width:100%;display:flex;align-items:center;gap:14px;text-align:left;padding:8px;margin-bottom:14px;border-radius:4px;
  color:#312313;background:linear-gradient(#ffe2a0,#e4a851);border:1px solid var(--brass);box-shadow:inset 0 0 0 3px #efbd73,inset 0 0 0 4px #996029,0 4px 14px #0004;
}
.fm-last {font:inherit}
.fm-last[hidden] {display:none}
.fm-last img {width:104px;height:58px;object-fit:cover;border:1px solid #543a23;border-radius:2px;margin:2px 0 2px 2px;flex:none;background:#19464a}
.fm-last > span {min-width:0}
.fm-last b {display:block;font:800 18px/1.15 var(--display);overflow-wrap:anywhere;margin-bottom:3px}
.fm-last span span {font-size:15px;color:#4d3a26}
.fm-root[data-last="1"] #fm-new {color:var(--cream);background:linear-gradient(#19454b,#0b2930);font-weight:600;box-shadow:inset 0 0 0 3px #0e262b,inset 0 0 0 4px #e7b7676b,0 4px 14px #0004}
.fm-quality {padding:0;border:0;margin:clamp(20px,3.4vh,42px) 0 0;min-width:0;text-shadow:0 1px 3px #031519}
.fm-quality legend {margin:auto auto 9px}
.fm-seg {display:flex;position:relative;background:#0c2329eb;border:1px solid #bd9f68;border-radius:4px;padding:3px}
.fm-seg input {opacity:0;position:absolute;width:1px;height:1px}
.fm-seg label {flex:1;line-height:36px;font-weight:700;border-radius:2px}
.fm-seg label:hover {background-color:#22454a}
.fm-seg input:checked+label {background:#ebc280;color:#192a28;text-shadow:none}
#fm-qnote {margin:8px 0 0;font-size:14px;min-height:2.4em;color:#f0dfc9}
.fm-land,.fm-towns,.fm-load,#fm-apply-txt,.fm-root:not([data-phase="choose"]) .fm-choose {display:none}
.fm-root[data-phase="loading"] .fm-load,.fm-root[data-phase="applying"] #fm-apply-txt {display:block}
.fm-load {background:#09242bec;border:1px solid #b08854;padding:24px;border-radius:4px}
.fm-load .fm-era,.fm-load dt {color:var(--brass)}
.fm-load h2 {font:600 26px var(--display);margin:10px 0;overflow-wrap:anywhere}
.fm-bar {height:4px;background:#fff2;margin:24px 0 10px}
.fm-bar i {height:100%;display:block;background:var(--brass)}
.fm-status {display:flex;justify-content:space-between;gap:6px}
.fm-load dl {display:grid;grid-template-columns:1fr 2fr;gap:7px;text-align:left;padding:16px 0;border-block:1px solid #bd9f6859}
.fm-load dd,.fm-load p {margin:0}
.fm-root[data-mode="open"] .fm-load p {display:none}
/* where to land */
.fm-root[data-phase="land"] .fm-stage {width:min(1010px,calc(100vw - 40px));margin:auto}
.fm-root[data-phase="land"] .fm-brand {display:none}
.fm-root[data-phase="land"] .fm-land {
  display:grid;grid-template-columns:minmax(0,1fr) 318px;grid-template-rows:auto 1fr;gap:16px 22px;text-align:left;color:var(--ink);
  background:linear-gradient(105deg,#fff2cf,#e6c48c);border:1px solid #ffd794;outline:1px solid #926b37;outline-offset:-6px;padding:22px 24px;box-shadow:0 8px 30px #0007;
}
.fm-land header {grid-column:1/-1}
.fm-land h2,.fm-towns h2 {font:800 25px/1.1 var(--display);margin:0 0 5px}
.fm-land header p,.fm-towns header p {margin:0;color:#4d3a26}
/* saved towns */
.fm-root[data-phase="towns"] .fm-stage {width:min(720px,calc(100vw - 24px));margin:auto}
.fm-root[data-phase="towns"] .fm-brand {display:none}
.fm-root[data-phase="towns"] .fm-towns {
  display:grid;gap:14px;text-align:left;color:var(--ink);padding:22px 24px;
  background:linear-gradient(105deg,#fff2cf,#e6c48c);border:1px solid #ffd794;outline:1px solid #926b37;outline-offset:-6px;box-shadow:0 8px 30px #0007;
}
#fm-towns-say[data-bad="1"] {color:#98281b;font-weight:700}
#fm-towns-list {list-style:none;margin:0;padding:0;display:grid;gap:8px;max-height:max(250px,calc(100vh - 290px));overflow:auto}
#fm-towns-list:empty {display:none}
.fm-town {display:grid;grid-template-columns:128px minmax(0,1fr) auto;gap:14px;align-items:center;padding:8px;border:1px solid #926b3766;background:#fffbdf59;border-radius:3px}
.fm-town > img,.fm-town > i {width:128px;height:72px;object-fit:cover;border:1px solid #543a23;border-radius:2px;background:#447479}
.fm-town h3 {font:800 18px/1.15 var(--display);margin:0 0 3px;overflow-wrap:anywhere}
.fm-town p {margin:0;color:#3f3322}
.fm-town .fm-town-when {font-size:15px;color:#5c4327}
.fm-town-acts {display:flex;align-items:center;gap:6px}
.fm-town-acts .fm-row {min-height:40px}
.fm-town-acts .fm-town-open {background:#19464a;color:#fff0bc;border-color:#203339;padding:0 16px}
.fm-town-acts .fm-town-pic {width:40px;padding:0;display:grid;place-items:center}
.fm-town-pic svg {width:20px}
.fm-town-acts .fm-town-bad {background:#98281b;color:#fff0dc;border-color:#5f150c}
#fm-towns-back,#fm-towns-file {color:var(--cream)}
.fm-land-chart {position:relative;align-self:start;width:min(100%,calc(100vh - 170px));justify-self:center;aspect-ratio:1;border:1px solid #543a23;outline:1px solid #926b37;outline-offset:3px;background:#447479}
#fm-landmap {width:100%;height:100%;display:block;cursor:crosshair}
#fm-pins {position:absolute;inset:0;pointer-events:none}
.fm-pin {pointer-events:auto;position:absolute;width:44px;height:44px;margin:-38px 0 0 -14px;padding:0;border:0;background:none}
.fm-pin::before {content:'';position:absolute;left:12px;bottom:6px;width:3px;height:30px;background:#2b1b10;border-radius:2px;box-shadow:0 0 0 1px #fff3cf99}
.fm-pin::after {content:'';position:absolute;left:15px;bottom:20px;width:21px;height:15px;background:#fff0c4;clip-path:polygon(0 0,100% 50%,0 100%);filter:drop-shadow(0 1px 1px #0009)}
.fm-pin[data-on="1"] {z-index:2;transform:scale(1.35);transform-origin:14px 38px}
.fm-pin[data-on="1"]::after {background:#c0392b}
.fm-own {position:absolute;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;border:3px solid #c0392b;box-shadow:0 0 0 2px #fff3cf,inset 0 0 0 2px #fff3cf}
.fm-own[data-bad="1"] {border-color:#5a5148;opacity:.8}
.fm-land-side {display:flex;flex-direction:column;gap:12px;min-width:0}
#fm-places {display:flex;flex-wrap:wrap;gap:6px}
.fm-row {border:1px solid #926b37;background:#fffbdf66;color:var(--ink);font:700 15px 'Alegreya Sans',system-ui,sans-serif;padding:0 11px;min-height:36px;border-radius:3px}
.fm-row[data-on="1"] {background:#19464a;color:#fff0bc;border-color:#203339}
#fm-place {flex:1}
#fm-place h3 {font:800 20px var(--display);margin:6px 0 4px}
#fm-place p {margin:0;min-height:3.6em}
#fm-place dl {display:grid;grid-template-columns:auto 1fr;gap:7px 12px;margin:14px 0 10px;align-items:center}
#fm-place dt {font-weight:700}
#fm-place dd {margin:0;display:flex;align-items:center;gap:9px;font-variant-numeric:tabular-nums}
#fm-place dd i {flex:1;height:11px;border-radius:2px;background:linear-gradient(var(--ink),var(--ink)) 0/var(--w) 100% no-repeat,#54361f2b}
#fm-place dd span {width:3.1em;text-align:right}
#fm-place .fm-land-note {font-size:15px;color:#5c4327;min-height:2.4em}
#fm-place .fm-land-ore {white-space:nowrap}
#fm-place .fm-land-ore::before {content:'';display:inline-block;width:.6em;height:.6em;margin-right:.35em;border-radius:50%;background:rgb(46,150,122)}
.fm-land-go {display:grid;grid-template-columns:104px 1fr;gap:10px}
.fm-land-go .fm-choice {height:52px;padding:0 8px;font-size:17px}
.fm-land-go .fm-choice::after {content:none}
#fm-go {color:#312313;background:linear-gradient(#ffe2a0,#e4a851);font-weight:800;box-shadow:inset 0 0 0 3px #efbd73,inset 0 0 0 4px #996029}
#fm-go:disabled {filter:grayscale(.8);opacity:.6;cursor:default}
@media(max-height:760px) and (min-width:701px){
  .fm-stage{width:350px;padding:15px 0}
  .fm-brand{margin-bottom:18px}
  .fm-brand img{width:52px}
  .fm-brand h1{font-size:66px;margin:2px 0 10px}
  .fm-chart{margin-bottom:14px}
  .fm-quality{margin-top:18px}
  .fm-load{padding:16px}
}
@media(max-height:930px) and (min-width:701px){
  .fm-root[data-last="1"] .fm-brand {margin-bottom:16px}
  .fm-root[data-last="1"] .fm-brand img {width:46px}
  .fm-root[data-last="1"] .fm-brand h1 {font-size:62px;margin:2px 0 8px}
  .fm-root[data-last="1"] .fm-chart {margin-bottom:12px;padding:12px 18px}
  .fm-root[data-last="1"] .fm-quality {margin-top:16px}
}
@media(max-width:1050px){
  .fm-root{background-position:64% center;background-image:linear-gradient(90deg,#031519ed,#03151995 40%,transparent 74%),url('/assets/menu/corsair-haven.webp')}
}
@media(max-width:700px){
  .fm-root{background-position:70% center;background-image:linear-gradient(#04151c30,#04151c6e 32%,#04151cf0 75%),url('/assets/menu/corsair-haven.webp')}
  .fm-stage{width:min(90%,372px);margin:auto;padding:20px 0}
  .fm-brand{margin-bottom:clamp(42px,16vh,190px)}
  .fm-root[data-last="1"] .fm-brand{margin-bottom:clamp(22px,5vh,70px)}
  .fm-brand h1{font-size:clamp(56px,17vw,76px)}
  .fm-brand img{width:54px}
  .fm-chart{gap:12px;padding:16px}
  .fm-fields input{font-size:16px}
  .fm-choice{font-size:15px}
  .fm-choice svg{width:22px}
  .fm-era{letter-spacing:.14em}
}
@media(max-width:820px){
  .fm-root[data-phase="land"] .fm-stage {width:min(100vw - 16px,520px);padding:8px 0}
  .fm-root[data-phase="land"] .fm-land {grid-template-columns:minmax(0,1fr);grid-template-rows:none;padding:16px;gap:12px}
  .fm-land-chart {width:min(100%,46vh)}
  .fm-land h2 {font-size:21px}
  #fm-place p {min-height:0}
  #fm-place dl {margin:10px 0 8px;gap:4px 12px}
}
@media(max-width:600px){
  .fm-root[data-phase="towns"] .fm-stage {padding:8px 0}
  .fm-root[data-phase="towns"] .fm-towns {padding:16px 14px}
  #fm-towns-list {max-height:none}
  .fm-towns .fm-land-go {position:sticky;bottom:0;margin:0 -6px -8px;padding:10px 6px 8px;background:linear-gradient(#ecd1a000,#ecd1a0 10px)}
  .fm-town {grid-template-columns:96px minmax(0,1fr);gap:8px 12px}
  .fm-town > img,.fm-town > i {width:96px;height:62px}
  .fm-town-acts {grid-column:1/-1;justify-content:flex-end}
  .fm-town-acts .fm-row {min-height:44px}
  .fm-town-acts .fm-town-pic {width:44px}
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
