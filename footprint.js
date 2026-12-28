// The footprint: a real print pressed into sand, one toe for each part of
// life. Areas follow the tonnes (each toe by its own, the sole by the total),
// so a print half the size really is half the footprint, and each ring on a
// toe is half a tonne. Drawn live with WebGL; where that isn't available the
// same shapes are drawn as plain SVG. No libraries, nothing leaves the page.
//
//   CO2_PRINT.layout(t)            the shape for five values in tonnes
//   CO2_PRINT.svg(t, { ... })      a small flat print, for cards and pictures
//   CO2_PRINT.stage({ colors })    one live print that moves between pages:
//                                  .mount(slot, view) .detach() .node
(function () {
  "use strict";
  // The sole in its own units: the ball of the foot at 0,0 and 1 wide each side.
  const SOLE = "M-0.04 2.82C-0.08 2.81 -0.19 2.80 -0.26 2.77C-0.32 2.74 -0.37 2.70 -0.42 2.66C-0.47 2.61 -0.51 2.56 -0.54 2.50C-0.58 2.45 -0.61 2.38 -0.63 2.31C-0.65 2.24 -0.66 2.15 -0.66 2.07C-0.66 1.99 -0.65 1.89 -0.63 1.82C-0.61 1.75 -0.58 1.68 -0.55 1.62C-0.52 1.56 -0.49 1.51 -0.45 1.45C-0.41 1.40 -0.37 1.34 -0.33 1.29C-0.30 1.23 -0.25 1.18 -0.24 1.11C-0.22 1.05 -0.21 0.95 -0.23 0.89C-0.25 0.82 -0.31 0.78 -0.35 0.73C-0.40 0.69 -0.46 0.65 -0.51 0.61C-0.57 0.58 -0.63 0.54 -0.68 0.50C-0.73 0.46 -0.78 0.42 -0.82 0.37C-0.86 0.32 -0.90 0.26 -0.93 0.20C-0.95 0.13 -0.98 0.06 -0.99 -0.02C-0.99 -0.09 -0.98 -0.19 -0.96 -0.26C-0.94 -0.33 -0.91 -0.39 -0.87 -0.44C-0.83 -0.49 -0.78 -0.54 -0.73 -0.58C-0.68 -0.62 -0.62 -0.65 -0.56 -0.68C-0.49 -0.71 -0.43 -0.73 -0.35 -0.75C-0.27 -0.76 -0.18 -0.77 -0.10 -0.77C-0.01 -0.77 0.07 -0.76 0.15 -0.74C0.23 -0.73 0.30 -0.71 0.37 -0.68C0.43 -0.66 0.49 -0.63 0.55 -0.59C0.61 -0.56 0.66 -0.52 0.71 -0.47C0.76 -0.43 0.81 -0.39 0.85 -0.33C0.89 -0.28 0.92 -0.23 0.95 -0.17C0.98 -0.10 1.01 -0.03 1.01 0.05C1.02 0.13 1.01 0.23 1.00 0.30C0.98 0.38 0.95 0.43 0.92 0.50C0.90 0.56 0.86 0.62 0.83 0.68C0.80 0.74 0.77 0.80 0.74 0.87C0.72 0.94 0.70 1.01 0.69 1.09C0.67 1.17 0.67 1.26 0.67 1.35C0.67 1.43 0.68 1.52 0.69 1.60C0.70 1.69 0.71 1.77 0.71 1.86C0.71 1.94 0.70 2.03 0.68 2.11C0.67 2.18 0.64 2.25 0.61 2.32C0.59 2.38 0.56 2.44 0.52 2.49C0.48 2.55 0.44 2.60 0.39 2.64C0.35 2.69 0.30 2.73 0.23 2.76C0.17 2.79 0.06 2.81 0.02 2.82C-0.03 2.83 0.01 2.83 -0.04 2.82Z";
  const N = 5, GAP = 0.035;
  const sum = (t) => t.reduce((a, b) => a + b, 0);
  const reduced = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: true };

  const AS_GIVEN = [0, 1, 2, 3, 4];
  // The toes' places from the biggest down, so the biggest is the big toe.
  const bySize = (t) => AS_GIVEN.slice().sort((a, b) => t[b] - t[a] || a - b);

  // y points up. Toes sit along the top of the sole, the big toe's place on
  // the left. `ord` says which value has which place (ord[0] is the big toe);
  // the toes come back in the order of the values, wherever they sit.
  // `total` sizes the sole when it isn't simply the toes added up.
  function layout(t, ord, total) {
    ord = ord || AS_GIVEN;
    const T = total == null ? sum(t) : total, B = Math.max(0.1, 0.145 * Math.sqrt(T));
    const r = t.map((x) => Math.max(0.022, 0.08 * Math.sqrt(Math.max(0, x))));
    const W = r.reduce((s, x) => s + 1.76 * x, 0) + (N - 1) * GAP, toes = [];
    let x = -W / 2 - 0.04 * B;
    ord.forEach((i) => {
      const rx = 0.88 * r[i], ry = 1.14 * r[i], cx = x + rx;
      x += 2 * rx + GAP;
      const u = Math.max(-1, Math.min(1, cx / (B * 1.12)));
      const top = B * (0.8 * Math.sqrt(1 - 0.74 * u * u) - 0.2 * u);
      toes[i] = { x: cx, y: top + 0.03 + 0.06 * B + ry, rx, ry, t: t[i] };
    });
    const a = toes[ord[0]], z = toes[ord[N - 1]];
    return {
      B, toes, T, oy: 0, bottom: -2.83 * B,
      top: Math.max(...toes.map((o) => o.y + o.ry)),
      left: Math.min(-B, a.x - a.rx), right: Math.max(B, z.x + z.rx),
    };
  }
  // Inside an outline (k = 1): every part keeps the place it has in `ref`
  // and shrinks where it stands, so you can see what each change took off.
  function nest(t, ref, k, ord) {
    const a = layout(t, ord), b = layout(ref, ord), m = (p, q) => p + (q - p) * k;
    return Object.assign({}, a, {
      oy: k * -1.03 * (b.B - a.B),
      toes: a.toes.map((o, i) => Object.assign({}, o, { x: m(o.x, b.toes[i].x), y: m(o.y, b.toes[i].y) })),
      left: m(a.left, Math.min(a.left, b.left)), right: m(a.right, Math.max(a.right, b.right)),
      top: m(a.top, Math.max(a.top, b.top)), bottom: m(a.bottom, Math.min(a.bottom, b.bottom)),
    });
  }

  // Two footprints, one over the other: every toe shares its centre with the
  // other's, and the smaller sole stands inside the larger, clear of its arch
  // (0.26, -0.9 is a point the whole edge can be seen from). a and b are
  // { t, total }.
  function pair(a, b, ord) {
    const over = layout(a.t.map((x, i) => Math.max(x, b.t[i])), ord, Math.max(a.total, b.total));
    return [a, b].map((v) => {
      const L = layout(v.t, ord, v.total);
      return Object.assign({}, over, { B: L.B, T: L.T, ox: 0.26 * (over.B - L.B), oy: -0.9 * (over.B - L.B), toes: L.toes.map((o, i) => Object.assign({}, o, { x: over.toes[i].x, y: over.toes[i].y })) });
    });
  }

  // A flat print. o.unit: pixels per layout unit; o.colors: five toe colours;
  // o.sole: the sole's colour; o.outline: draw dashed outlines instead;
  // o.order: the toes' places (see layout).
  function svg(t, o) {
    o = o || {};
    const L = layout(t, o.order), k = o.unit || 100, pad = 3;
    const w = (L.right - L.left) * k + 2 * pad, h = (L.top - L.bottom) * k + 2 * pad;
    const cx = -L.left * k + pad, cy = L.top * k + pad;
    const paint = (c) => (o.outline ? 'fill="none" stroke="' + o.outline + '" stroke-width="1.5" stroke-dasharray="5 4"' : 'fill="' + c + '"');
    return '<svg class="' + (o.cls || "fp-mini") + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" viewBox="0 0 ' + w.toFixed(1) + " " + h.toFixed(1) + '" aria-hidden="true">' +
      '<path d="' + SOLE + '" transform="translate(' + cx.toFixed(1) + " " + cy.toFixed(1) + ") scale(" + (L.B * k).toFixed(2) + ')" ' + paint(o.sole || "currentColor") + ' vector-effect="non-scaling-stroke"/>' +
      L.toes.map((e, i) => '<ellipse cx="' + (cx + e.x * k).toFixed(1) + '" cy="' + (cy - e.y * k).toFixed(1) + '" rx="' + (e.rx * k).toFixed(1) + '" ry="' + (e.ry * k).toFixed(1) + '" ' + paint((o.colors && o.colors[i]) || o.sole || "currentColor") + "/>").join("") + "</svg>";
  }

  const VS = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
  const FS = `precision highp float;
uniform vec2 uRes,uC,uR,uO,uGO;uniform float uU,uB,uGB,uGhost,uUnder,uFocus;uniform vec3 uL,uSC,uSC2,uSand,uShade,uHi,uLine;
uniform vec4 uT[5];uniform vec4 uG[5];uniform vec4 uTC[5];
float ell(vec2 p,vec2 r){float a=length(p/r),b=length(p/(r*r))+1e-6;return a*(a-1.)/b;}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float sole(vec2 p,float B){vec2 q=p/B;
 float a=ell(vec2(q.x*.98-q.y*.199,q.x*.199+q.y*.98),vec2(1.,.76));
 vec2 v=vec2(-.2,-1.45),w=q-vec2(.36,-.3);float b=length(w-v*clamp(dot(w,v)/dot(v,v),0.,1.))-.43;
 float c=ell(q-vec2(-.02,-2.08),vec2(.64,.74));
 return smin(smin(a,b,.45),c,.5)*B;}
float toe(vec2 p,vec4 t){return ell(p-t.xy,t.zw);}
float press(float d,float D,float w){
 float in_=smoothstep(.006,-w,d);
 return -D*in_*(.82+.18*smoothstep(0.,-w*2.6,d))+.017*exp(-pow((d-.02)/.02,2.))+.006*exp(-pow((d-.06)/.05,2.));}
float under(vec2 p){
 float h=press(sole(p-uGO,uGB),.03+.05*min(uGB,.7),.05+.05*uGB);
 for(int i=0;i<5;i++)h+=press(toe(p,uG[i]),.014+.22*uG[i].z,.012+.34*uG[i].z);
 return h;}
float base(vec2 p){
 float h=press(sole(p-uO,uB),.03+.05*min(uB,.7),.05+.05*uB);
 for(int i=0;i<5;i++)h+=press(toe(p,uT[i]),.014+.22*uT[i].z,.012+.34*uT[i].z);
 if(uUnder>.01)h+=under(p)*uUnder;
 return h;}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float grain(vec2 p,float k){return .06*vn(p*1.5+3.)+.02*vn(p*3.7+9.)+k*(.0014*vn(p*26.)+.0016*vn(p*78.)+.0013*vn(p*190.));}
float K;
float H(vec2 p){return base(p)+grain(p,K);}
void main(){
 vec2 s=(gl_FragCoord.xy-uC)/uU;vec2 p=vec2(s.x*uR.x+s.y*uR.y,-s.x*uR.y+s.y*uR.x);
 vec2 L2=vec2(uL.x*uR.x+uL.y*uR.y,-uL.x*uR.y+uL.y*uR.x);
 float ds=sole(p-uO,uB),dt=1e3;vec4 tc=uTC[0],tt=uT[0];float id=0.;
 for(int i=0;i<5;i++){float d=toe(p,uT[i]);if(d<dt){dt=d;tc=uTC[i];tt=uT[i];id=float(i);}}
 K=mix(1.,.45,smoothstep(.01,-.05,min(ds,dt)));
 float e=1.4/uU,h0=H(p);
 vec3 n=normalize(vec3(h0-H(p+vec2(e,0.)),h0-H(p+vec2(0.,e)),e));
 float lit=dot(n,normalize(vec3(L2,uL.z)))/normalize(vec3(L2,uL.z)).z;
 float hb=base(p),occ=0.;vec2 dir=normalize(L2);float sl=uL.z/length(L2);
 for(int i=1;i<9;i++){float t=float(i)*.016;occ=max(occ,base(p+dir*t)-hb-t*sl);}
 lit*=1.-.55*smoothstep(0.,.03,occ);
 vec3 col=lit<1.?mix(uShade,uSand,clamp(lit,0.,1.)):mix(uSand,uHi,clamp((lit-1.)*.7,0.,.9));
 float px=1./uU,us=0.,ut=0.,edge=0.;
 if(uUnder>.01){
  float du=sole(p-uGO,uGB);us=smoothstep(.006,-.03,du);
  for(int i=0;i<5;i++){float d=toe(p,uG[i]);du=min(du,d);ut=max(ut,smoothstep(.004,-.014,d));}
  col=mix(col,mix(col,uShade,.24),max(us,ut));
  edge=(1.-smoothstep(px*.5,px*2.,abs(du)))*.42;}
 float ins=smoothstep(.004,-.03-.05*uB,ds);
 vec3 ice=mix(uSC,uSC2,smoothstep(-.03,-.36*uB,ds))*(.4+.62*clamp(lit,0.,1.25));
 col=mix(col,ice,ins*.86);
 float ring=abs(fract(-ds/(.075*uB+.01))-.5)*(.075*uB+.01);
 col=mix(col,uHi,(1.-smoothstep(px*.4,px*1.6,ring))*step(ds,-.04)*.13);
 if(uGB<uB)col=mix(col,uHi,ins*us*.2);
 float it=smoothstep(.003,-.35*tt.z,dt);
 vec3 tcol=tc.rgb*(.46+.52*clamp(lit,0.,1.2));
 float dimm=uFocus<0.||abs(uFocus-id)<.5?1.:.55;
 col=mix(col,mix(col,tcol,.9),it*dimm);
 float rho=length((p-tt.xy)/tt.zw),rr=tc.a*rho*rho*2.;
 float aa=max(1e-4,tc.a*4.*rho/min(tt.z,tt.w)*px);
 float g=abs(fract(rr+.5)-.5);
 col=mix(col,uHi,(1.-smoothstep(aa*.45,aa*1.35,g))*step(rho,.97)*step(.5,rr+.25)*.5*dimm*(1.-smoothstep(4.,8.,tc.a)*smoothstep(.1,.32,aa)));
 for(int i=0;i<5;i++)if(uUnder>.01&&uG[i].z<uT[i].z)col=mix(col,uHi,smoothstep(.004,-.014,toe(p,uG[i]))*it*.3);
 col=mix(col,mix(uLine,uHi,step(min(ds,dt),0.)),edge);
 if(uGhost>.01){float dg=sole(p,uGB);for(int i=0;i<5;i++)dg=min(dg,toe(p,uG[i]));
  col=mix(col,uLine,(1.-smoothstep(px*.6,px*1.7,abs(dg)))*uGhost*.8);}
 gl_FragColor=vec4(col,1.);
}`;

  const rgb = (c) => {
    let m = /^#([0-9a-f]{6})$/i.exec(c || "");
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    m = /(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(c || "");
    return m ? [+m[1], +m[2], +m[3]] : [120, 120, 120];
  };
  const unit = (c) => rgb(c).map((v) => v / 255);

  function program(canvas) {
    let gl = null;
    try { gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" }); } catch (e) {}
    if (!gl) return null;
    const sh = (kind, src) => { const o = gl.createShader(kind); gl.shaderSource(o, src); gl.compileShader(o); return o; };
    const P = gl.createProgram();
    gl.attachShader(P, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(P, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(P);
    if (!gl.getProgramParameter(P, gl.LINK_STATUS)) return null;
    gl.useProgram(P);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(P, "p");
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    const U = {};
    ["uRes", "uC", "uR", "uO", "uGO", "uU", "uB", "uGB", "uGhost", "uUnder", "uFocus", "uL", "uSC", "uSC2", "uSand", "uShade", "uHi", "uLine", "uT", "uG", "uTC"].forEach((n) => (U[n] = gl.getUniformLocation(P, n)));
    return { gl, U };
  }

  // One live print for the whole site. The page is redrawn from scratch on
  // every change, so the print is a node that's kept and put back into the
  // new page's slot: it carries on from where it was instead of starting over.
  function stage(opts) {
    const node = document.createElement("div");
    node.className = "fp";
    node.innerHTML = '<canvas class="fp-c" aria-hidden="true"></canvas><svg class="fp-o" aria-hidden="true"><g class="fp-v"></g><g class="fp-l"></g></svg><ol class="fp-labels"></ol>';
    const canvas = node.querySelector("canvas"), over = node.querySelector(".fp-o"), vec = node.querySelector(".fp-v"), lines = node.querySelector(".fp-l"), list = node.querySelector(".fp-labels");
    let glp = null, tried = false, theme = null, view = {}, slot = null, w = 0, h = 0, raf = 0, last = 0, focus = -1, ratio = 0;
    // Which value has which place. A new order walks the toes across.
    let ord = AS_GIVEN, was = AS_GIVEN, moved = 1;
    const S = { t: [0, 0, 0, 0, 0], g: [0, 0, 0, 0, 0], gh: 0 }, goal = { t: [0, 0, 0, 0, 0], g: [0, 0, 0, 0, 0], gh: 0 };
    let vel = [0, 0, 0, 0, 0];
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); glp = null; draw(); });
    canvas.addEventListener("webglcontextrestored", () => { glp = program(canvas); draw(); });

    function geo() {
      const L = view.L || nest(S.t, S.g, S.gh, ord);
      if (moved < 1) {
        const from = nest(S.t, S.g, S.gh, was), e = 1 - Math.pow(1 - moved, 3);
        L.toes.forEach((o, i) => { const p = from.toes[i], far = o.x - p.x; o.x = p.x + far * e; o.y = p.y + (o.y - p.y) * e + (Math.abs(far) > 0.02 ? Math.sin(Math.PI * e) * (far > 0 ? 0.09 : 0.03) : 0); });
      }
      const b = view.box, turn = view.turn || 0, c = Math.cos(turn), s = Math.sin(turn);
      const FW = L.right - L.left, FH = L.top - L.bottom, side = !!view.side;
      const bw = side ? b.h : b.w, bh = side ? b.w : b.h;
      // Small footprints look small: up to about 5 tonnes the scale is fixed.
      const u = Math.min(bh / Math.max(view.min || 1.56, FH), bw / Math.max(1.02, FW));
      const rot = (x, y) => [x * c - y * s, x * s + y * c];
      const m = rot((L.right + L.left) / 2, (L.top + L.bottom) / 2), cx = b.x + b.w / 2 - m[0] * u, cy = b.y + b.h / 2 + m[1] * u;
      const at = (x, y) => { const q = rot(x, y); return [cx + q[0] * u, cy - q[1] * u]; };
      return { L, u, c, s, cx, cy, at };
    }
    function draw() {
      if (!w || !h || !theme || !view.box) return;
      const G = geo(), dpr = ratio || Math.min(1.5, window.devicePixelRatio || 1);
      if (!tried) { tried = true; glp = program(canvas); }
      canvas.style.visibility = glp ? "" : "hidden";
      if (glp) {
        const gl = glp.gl, U = glp.U, W = Math.round(w * dpr), H = Math.round(h * dpr);
        if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
        gl.viewport(0, 0, W, H);
        const g = view.under || layout(S.g, ord), flat = (L) => new Float32Array([].concat(...L.toes.map((o) => [o.x, o.y, o.rx, o.ry])));
        gl.uniform2f(U.uRes, W, H); gl.uniform2f(U.uC, G.cx * dpr, (h - G.cy) * dpr); gl.uniform1f(U.uU, G.u * dpr); gl.uniform2f(U.uR, G.c, G.s);
        gl.uniform1f(U.uB, G.L.B); gl.uniform2f(U.uO, G.L.ox || 0, G.L.oy); gl.uniform1f(U.uGB, g.B); gl.uniform2f(U.uGO, g.ox || 0, view.under ? g.oy : 0); gl.uniform1f(U.uUnder, view.under ? 0.5 : 0); gl.uniform1f(U.uGhost, S.gh); gl.uniform1f(U.uFocus, focus);
        gl.uniform3f(U.uL, -0.55, 0.6, 0.62);
        gl.uniform3fv(U.uSC, unit(theme.sole)); gl.uniform3fv(U.uSC2, unit(theme.deep)); gl.uniform3fv(U.uSand, unit(theme.sand));
        gl.uniform3fv(U.uShade, unit(theme.shade)); gl.uniform3fv(U.uHi, unit(theme.light)); gl.uniform3fv(U.uLine, unit(theme.line));
        gl.uniform4fv(U.uT, flat(G.L)); gl.uniform4fv(U.uG, flat(g));
        gl.uniform4fv(U.uTC, new Float32Array([].concat(...S.t.map((t, i) => unit(theme.toes[i]).concat(t)))));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (vec.firstChild) vec.innerHTML = "";
      } else {
        const deg = (-Math.atan2(G.s, G.c) * 180) / Math.PI, L = G.L;
        const foot = (F, oy, paint) => '<path d="' + SOLE + '" transform="translate(0 ' + (-oy * G.u).toFixed(1) + ") scale(" + (F.B * G.u).toFixed(2) + ')" vector-effect="non-scaling-stroke" ' + paint(-1) + "/>" +
          F.toes.map((o, i) => '<ellipse cx="' + (o.x * G.u).toFixed(1) + '" cy="' + (-o.y * G.u).toFixed(1) + '" rx="' + (o.rx * G.u).toFixed(1) + '" ry="' + (o.ry * G.u).toFixed(1) + '" ' + paint(i) + "/>").join("");
        vec.innerHTML = '<g transform="translate(' + G.cx.toFixed(1) + " " + G.cy.toFixed(1) + ") rotate(" + deg.toFixed(2) + ')">' +
          foot(L, L.oy, (i) => 'fill="' + (i < 0 ? theme.sole : theme.toes[i]) + '"') +
          (S.gh > 0.01 ? foot(layout(S.g, ord), 0, () => 'fill="none" stroke="' + theme.line + '" stroke-width="1.5" stroke-dasharray="5 4" opacity="' + (S.gh * 0.8).toFixed(2) + '"') : "") + "</g>";
      }
      // A line from each label down to its own toe.
      if (view.labels) {
        const y0 = view.labelsH;
        lines.innerHTML = G.L.toes.map((o, i) => {
          const tip = G.at(o.x, o.y + o.ry * 0.86), x = (ord.indexOf(i) + 0.5) * ((w - 2 * view.padX) / N) + view.padX;
          return '<path class="' + (focus === i ? "on" : S.t[i] < 0.005 ? "off" : "") + '" d="M' + x.toFixed(1) + " " + (y0 + 2).toFixed(1) + "V" + (y0 + 10).toFixed(1) + "L" + tip[0].toFixed(1) + " " + (tip[1] - 2).toFixed(1) + '"/><circle class="' + (S.t[i] < 0.005 ? "off" : "") + '" cx="' + tip[0].toFixed(1) + '" cy="' + tip[1].toFixed(1) + '" r="2.5"/>';
        }).join("");
        list.querySelectorAll("b").forEach((el, k) => { const s = view.fmt(S.t[ord[k]]); if (el.textContent !== s) el.textContent = s; });
      }
      if (view.onFrame) view.onFrame(S.t, sum(S.t));
    }
    function step(now) {
      raf = 0;
      const dt = Math.min(0.033, (now - last) / 1000 || 0.016), calm = reduced.matches;
      last = now;
      let busy = false;
      for (let i = 0; i < N; i++) {
        // A soft spring, so a change lands like a step.
        vel[i] += ((goal.t[i] - S.t[i]) * 120 - vel[i] * 17) * dt;
        S.t[i] = Math.max(0, S.t[i] + vel[i] * dt);
        if (calm || (Math.abs(goal.t[i] - S.t[i]) < 0.002 && Math.abs(vel[i]) < 0.01)) { S.t[i] = goal.t[i]; vel[i] = 0; } else busy = true;
        S.g[i] = goal.g[i];
      }
      S.gh += (goal.gh - S.gh) * (calm ? 1 : 1 - Math.exp(-dt * 9));
      if (Math.abs(goal.gh - S.gh) > 0.01) busy = true; else S.gh = goal.gh;
      if (moved < 1) { moved = calm ? 1 : Math.min(1, moved + dt / 0.6); if (moved < 1) busy = true; }
      draw();
      if (busy) kick();
    }
    const kick = () => { if (!raf) { const t = performance.now(); if (t - last > 100) last = t - 16; raf = requestAnimationFrame(step); } };

    // Room for the print: under the labels when it stands up, all of it when
    // it lies on its side.
    function measure() {
      const r = node.getBoundingClientRect();
      w = Math.round(r.width); h = Math.round(r.height);
      if (!w || !h) return;
      over.setAttribute("viewBox", "0 0 " + w + " " + h);
      view.padX = parseFloat(getComputedStyle(list).paddingLeft) || 0;
      view.labelsH = view.labels ? list.offsetTop + list.offsetHeight : 0;
      const p = view.pad || [12, 12, 12, 12], top = view.labels ? view.labelsH + 26 : p[0];
      view.box = { x: p[3], y: top, w: Math.max(10, w - p[1] - p[3]), h: Math.max(10, h - top - p[2]) };
    }
    const ro = "ResizeObserver" in window ? new ResizeObserver(() => { if (node.isConnected) { measure(); draw(); } }) : null;
    if (ro) ro.observe(node);
    // One toe stands out: the one a page is about, or the label you're on.
    const setFocus = (i) => { const to = i >= 0 ? i : view.focus != null ? view.focus : -1; if (focus !== to) { focus = to; draw(); } };
    const toeOf = (e) => { const li = e.target.closest("li"); return li ? ord[[...list.children].indexOf(li)] : -1; };
    list.addEventListener("pointerover", (e) => setFocus(toeOf(e)));
    list.addEventListener("pointerleave", () => setFocus(-1));
    list.addEventListener("focusin", (e) => setFocus(toeOf(e)));
    list.addEventListener("focusout", () => setFocus(-1));

    let labelKey = "[]", pointing = 0;
    return {
      node,
      get slot() { return slot; },
      // v: { t, ghost, order, focus, labels: [{ name, href }], fmt, side, turn, pad, min, onFrame }
      mount(el, v) {
        const fresh = slot !== el || node.parentNode !== el, next = v.order || AS_GIVEN;
        slot = el;
        view = Object.assign({ fmt: (x) => x.toFixed(1) }, v);
        node.classList.toggle("side", !!v.side);
        focus = view.focus != null ? view.focus : -1;
        if (next.join() !== ord.join()) { was = ord; ord = next.slice(); moved = sum(S.t) < 0.01 || v.snap ? 1 : 0; }
        const key = JSON.stringify([v.labels || "", ord]);
        if (key !== labelKey) {
          labelKey = key;
          list.innerHTML = (v.labels ? ord.map((i) => v.labels[i]) : []).map((l) => "<li>" + (l.href ? '<a href="' + l.href + '">' : "<span>") + "<small>" + l.name + "</small><b></b>" + (l.href ? "</a>" : "</span>") + "</li>").join("");
        }
        list.hidden = !v.labels;
        lines.innerHTML = "";
        if (fresh) el.appendChild(node);
        theme = opts.theme();
        this.set(v);
        measure();
        draw();
      },
      set(v) {
        goal.t = v.t.map((x) => Math.max(0, +x || 0));
        goal.g = v.ghost ? v.ghost.slice() : v.keepGhost || goal.g;
        goal.gh = v.ghost && goal.g.some((x, i) => x - goal.t[i] > 0.005) ? 1 : 0;
        if (v.snap) { S.t = goal.t.slice(); S.g = goal.g.slice(); S.gh = goal.gh; vel = vel.map(() => 0); }
        kick();
      },
      // Makes one toe stand out for a moment.
      point(i, ms) {
        clearTimeout(pointing);
        setFocus(i);
        pointing = setTimeout(() => setFocus(-1), ms || 900);
      },
      // A still of any footprint at any size, as a 2D canvas to write on.
      // o: { box, order, theme, total, over: { t, total, line, onPrint } }.
      // `over` is a second footprint: a shallow print in the same sand, with
      // a fine edge that changes colour where it crosses the first.
      // The canvas comes back with `over`, what's needed to point at it.
      picture(W, H, t, o) {
        const kept = { w, h, view, theme, S: [S.t, S.g, S.gh], focus, ord, moved }, out = document.createElement("canvas");
        const two = o.over ? pair({ t, total: o.total != null ? o.total : sum(t) }, o.over, o.order) : null;
        // A part with no figure leaves no mark.
        if (two) two[1].toes.forEach((e, i) => { if (o.over.t[i] < 0.005) { e.x = 99; e.rx = e.ry = 0.001; } });
        out.width = W; out.height = H;
        theme = o.theme || opts.theme();
        w = W; h = H; ratio = 1; focus = -1; ord = o.order || AS_GIVEN; moved = 1; view = { box: o.box, min: o.min || 1.3, L: two && two[0], under: two && two[1] }; S.t = t.slice(); S.g = t.slice(); S.gh = 0;
        draw();
        const x = out.getContext("2d"), G = geo();
        const shape = (L, only) => {
          const m = new Path2D();
          for (let i = -1; i < N; i++) {
            if (only != null && only !== i) continue;
            const e = L.toes[i], k = L.B * G.u;
            if (i < 0) m.addPath(new Path2D(SOLE), { a: k, b: 0, c: 0, d: k, e: G.cx + (L.ox || 0) * G.u, f: G.cy - L.oy * G.u });
            else if (e.x < 50) { const c = new Path2D(); c.ellipse(G.cx + e.x * G.u, G.cy - e.y * G.u, e.rx * G.u, e.ry * G.u, 0, 0, Math.PI * 2); m.addPath(c); }
          }
          return m;
        };
        if (glp) x.drawImage(canvas, 0, 0);
        else {
          x.fillStyle = theme.sand; x.fillRect(0, 0, W, H);
          if (two) { x.save(); x.globalAlpha = 0.24; x.fillStyle = theme.shade; x.fill(shape(two[1])); x.restore(); }
          for (let i = -1; i < N; i++) { x.fillStyle = i < 0 ? theme.sole : theme.toes[i]; x.fill(shape(G.L, i)); }
        }
        if (two) {
          // Draws `run` in one colour on the sand and another on the print.
          const mine = shape(G.L), sand = new Path2D();
          sand.rect(0, 0, W, H); sand.addPath(mine);
          const both = (run) => [[mine, "nonzero", o.over.onPrint], [sand, "evenodd", o.over.line]].forEach(([clip, rule, col]) => { x.save(); x.clip(clip, rule); x.strokeStyle = x.fillStyle = col; run(x); x.restore(); });
          if (!glp) both(() => { x.lineWidth = 2.5; x.stroke(shape(two[1])); });
          const at = (u, v) => [G.cx + (u * two[1].B + two[1].ox) * G.u, G.cy + (v * two[1].B - two[1].oy) * G.u];
          out.over = { both, heel: at(0.712, 1.9), right: G.cx + Math.max(two[0].B, two[1].B) * G.u, u: G.u };
        }
        w = kept.w; h = kept.h; view = kept.view; theme = kept.theme; S.t = kept.S[0]; S.g = kept.S[1]; S.gh = kept.S[2]; focus = kept.focus; ord = kept.ord; moved = kept.moved; ratio = 0;
        draw();
        return out;
      },
      detach() { slot = null; if (node.parentNode) node.parentNode.removeChild(node); },
      retheme() { if (node.isConnected) { theme = opts.theme(); draw(); } },
    };
  }

  window.CO2_PRINT = { SOLE, layout, nest, pair, svg, stage, bySize };
})();
