import type { Layer, View } from "../canvas";
import { css, smooth, WHITE } from "../paint";
import { AIR, DEEP, LIGHT, MID, WARM, type Colour } from "../pearl";
import { shaderProgram } from "../sky";
import { measured, middle, noPearl, say, unitIn, type Draw } from "./measure";
import { readingAt } from "../series";

/** Half the beam's height, where the glass starts and how steeply it opens. */
const HALF = 0.18;
const EDGE = -0.34;
const SLOPE = 0.44;

const vec = (colour: Colour) =>
  `vec3(${colour.map((part) => (part / 255).toFixed(4)).join()})`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 origin;   // the picture's middle, in pixels
uniform float unit;    // pixels in one unit
uniform float value,time,lean,dots;
out vec4 result;
const vec3 DEEP=${vec(DEEP)},MID=${vec(MID)},AIR=${vec(AIR)},WARM=${vec(WARM)},ACCENT=${vec([201, 143, 136])},LIGHT=${vec(LIGHT)};
float film=1.;
float sq(float x){return x*x;}
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float over(float d){float e=1./unit;return smoothstep(e,-e,d);}
// The same recipe as pearlAt in sky.ts, without its warm second shine.
vec3 pearl(vec2 e,float drift){
  film=.4;
  float x=e.x,y=-e.y,z=sqrt(max(0.,1.-dot(e,e))),d=.75*sin(drift);
  float l=clamp(.62+.79*(-.56*x-.73*y+.36*z),0.,1.),b=.6*x+.8*y+.07*sin(d+x*2.);
  float shine=exp(-(sq(x+.36)+sq(y+.54))*12.),hot=exp(-(sq(x+.39)+sq(y+.54))*155.);
  float band=.5+.5*sin(z*12.+x*3.+y*4.+d),f=sin(6.*z+3.*y+2.*x-d*.7);
  float caustic=exp(-sq(y-.65+x*.32+.05*sin(d*.8+x*2.))*28.)*(.4+.6*z);
  vec3 c=vec3(49.+194.*l,82.+149.*l,139.+71.*l)/255.+vec3(17,18,29)/255.*band+vec3(21,-6,-13)/255.*f;
  c=mix(c,vec3(1.,.620,.502),caustic*.82);
  c=mix(c,vec3(.976,.808,.800),exp(-sq(b-.25)*19.)*.68);
  c=mix(c,vec3(.682,.859,.957),exp(-sq(y+.2-x*.34+.05*sin(d*.6))*29.)*.37);
  c=mix(c,vec3(1.,.945,.827),sq(1.-z)*.98);
  return c+shine*.19+hot*.67;
}
// Sky above one bright line, sea below it.
vec3 chrome(float y,float bend){
  float up=max(y,0.),dn=max(-y,0.);
  vec3 ink=mix(vec3(.13,.13,.17),DEEP,.42),mid=mix(MID,AIR,.35);
  vec3 s=mix(vec3(1.),mix(WARM,LIGHT,.75),smoothstep(0.,.07,up));
  s=mix(s,mix(AIR,LIGHT,.22),smoothstep(.05,.26,up));
  s=mix(s,mid,smoothstep(.24,.62,up));
  s=mix(s,ink,smoothstep(.62,1.,up)*.8);
  vec3 w=mix(ink,DEEP,smoothstep(0.,.25,dn));
  w=mix(w,mid,smoothstep(.2,.52,dn));
  w=mix(w,mix(WARM,LIGHT,.2),smoothstep(.5,.86,dn));
  w=mix(w,LIGHT,smoothstep(.84,1.,dn));
  return mix(w,s,smoothstep(-bend,bend,y));
}

vec4 picture(vec2 p){
  const float B=${HALF},L=.86,slope=${SLOPE};
  float split=B-2.*B*value,x=p.x-(${EDGE}),g=max(x,0.)*slope,soft=.004+max(x,0.)*.022;
  float up=smoothstep(soft,-soft,p.y-g-B)*smoothstep(-soft,soft,p.y-g-split);
  float down=smoothstep(-soft,soft,p.y+g+B)*smoothstep(soft,-soft,p.y+g-split);
  float before=step(x,0.),far=exp(-max(x,0.)*.28)*smoothstep(1.10,.50,p.x),edge=smoothstep(-1.12,-.62,p.x);
  float beam=smoothstep(soft,-soft,abs(p.y)-B);
  vec3 white=mix(LIGHT,vec3(1.),.4),coral=mix(ACCENT,WARM,.2);
  // The haze follows the light. On a side with no light it fades out.
  float fade=exp(-max(x,0.)*7.);
  float upper=exp(-max(max(p.y-g-B,split+g-p.y),0.)*7.)*step(split,p.y)*mix(fade,1.,smoothstep(0.,.04,value));
  float lower=exp(-max(max(-B-g-p.y,p.y+g-split),0.)*7.)*step(p.y,split)*mix(fade,1.,smoothstep(0.,.04,1.-value));
  float haze=exp(-max(abs(p.y)-B,0.)*7.)*before+(1.-before)*(upper+lower);
  vec4 c=vec4(mix(AIR,LIGHT,.2),haze*.26*edge*smoothstep(1.12,.2,p.x)*smoothstep(.98,.7,abs(p.y)));
  float a=beam*before*.96*edge;c=vec4(mix(c.rgb,white,a),max(c.a,a));
  a=up*(1.-before)*.96*far*step(1e-6,value);c=vec4(mix(c.rgb,white,a),max(c.a,a));
  a=down*(1.-before)*.96*far*step(1e-6,1.-value);c=vec4(mix(c.rgb,coral,a),max(c.a,a));
  vec2 q=vec2(x,p.y-split);
  float d=max(abs(q.y)-q.x*slope,q.x-L);
  if(d<.01){
    float u=q.x/L,w=q.y/max(q.x*slope,.001);
    vec3 s=mix(MID,AIR,.25+.25*u);
    float y=w*.55+.18*u-.12+.02*sin(time*.4)+.06*lean;
    s=mix(s,chrome(y*1.5,.02+.05*u),.50);
    float rim=min((q.x*slope-abs(q.y))*.915,L-q.x);
    s+=LIGHT*(exp(-rim*90.)*.55+exp(-rim*16.)*.16);
    s+=pearl(vec2(u*1.5-1.,w*.7),time*.2)*.14;
    a=over(d*.915)*.96;c=vec4(mix(c.rgb,s,a),max(c.a,a));
  }
  return c;
}
void main(){
  vec4 c=picture((gl_FragCoord.xy-origin)/unit);
  c.rgb=mix(c.rgb,1.-exp(-c.rgb*1.75),smoothstep(.8,1.4,max(c.r,max(c.g,c.b)))*.6);
  float l=clamp(dot(c.rgb,vec3(.3,.6,.1)),0.,1.);
  float n=hash(floor(gl_FragCoord.xy*max(dots,.67))+floor(time*12.)*17.)-.5;
  c.rgb+=n*film*.042*(.45+2.2*l*(1.-l));
  float a=clamp(c.a,0.,1.);
  result=vec4(clamp(c.rgb,0.,1.)*a,a);
}`;

/** The beam has one reusable offscreen canvas. A lost context is replaced
 * on the next frame. Without WebGL we draw the same split in plain lines. */
let glass: ReturnType<typeof openGlass> | undefined;

function openGlass() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { antialias: false });
  if (!gl) return null;
  const uniform = shaderProgram(gl, FRAGMENT);
  if (!uniform) return null;
  canvas.addEventListener("webglcontextlost", () => {
    if (glass?.canvas === canvas) glass = undefined;
  });
  const at = {
    origin: uniform("origin"),
    unit: uniform("unit"),
    value: uniform("value"),
    time: uniform("time"),
    lean: uniform("lean"),
    dots: uniform("dots"),
  };
  return { canvas, gl, at };
}

function paintGlass(
  { context, width, height, time, lean }: View,
  x: number,
  y: number,
  unit: number,
  yes: number,
  shown: number,
) {
  if (glass === undefined) glass = openGlass();
  if (!glass || glass.gl.isContextLost()) return false;
  const { canvas, gl, at } = glass;
  const left = Math.max(0, x - 1.14 * unit);
  const right = Math.min(width, x + 1.14 * unit);
  const top = Math.max(0, y - 0.98 * unit);
  const bottom = Math.min(height, y + 0.98 * unit);
  if (right - left < 2 || bottom - top < 2) return true;
  const scale = Math.min(
    1.5,
    window.devicePixelRatio || 1,
    Math.sqrt(2e6 / ((right - left) * (bottom - top))),
  );
  const w = Math.round((right - left) * scale);
  const h = Math.round((bottom - top) * scale);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  gl.viewport(0, 0, w, h);
  gl.uniform2f(at.origin, (x - left) * scale, (bottom - y) * scale);
  gl.uniform1f(at.unit, unit * scale);
  gl.uniform1f(at.value, yes);
  gl.uniform1f(at.time, time);
  gl.uniform1f(at.lean, lean);
  gl.uniform1f(at.dots, 1 / scale);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  context.save();
  context.globalAlpha = smooth(shown * 1.6 - 0.3);
  context.drawImage(canvas, left, top, right - left, bottom - top);
  context.restore();
  return true;
}

/** One beam meets the edge of the glass. Yes goes up and No goes down, and
 * each keeps the width it was given. */
const beamLayer = (yes: number): Layer => ({
  kind: "picture",
  rest: noPearl,
  draw(view, room, shown) {
    const unit = unitIn(room, view.rem, 2.02, 1.6);
    const { x, y } = middle(room);
    if (paintGlass(view, x, y, unit, yes, shown)) return;
    const { context } = view;
    const split = 2 * HALF * yes - HALF;
    const shape = (opacity: number, points: readonly [number, number][]) => {
      context.beginPath();
      for (const point of points) context.lineTo(...point);
      context.closePath();
      context.fillStyle = css(WHITE, opacity * shown);
      context.fill();
    };
    context.translate(x, y);
    context.scale(unit, unit);
    const rise = (1 - EDGE) * SLOPE;
    shape(0.9, [
      [-1, -HALF],
      [EDGE, -HALF],
      [EDGE, HALF],
      [-1, HALF],
    ]);
    if (yes > 0)
      shape(0.7, [
        [EDGE, -HALF],
        [1, -HALF - rise],
        [1, split - rise],
        [EDGE, split],
      ]);
    if (yes < 1)
      shape(0.35, [
        [EDGE, split],
        [1, split + rise],
        [1, HALF + rise],
        [EDGE, HALF],
      ]);
  },
});

export const beam: Draw = (visual) => {
  const market = measured(visual, ["yes", "no"]);
  if (!market) return;
  const [yes, no] = market.numbers as [number, number];
  if (yes < 0 || no < 0 || !(yes || no)) return;
  const estimate = readingAt(visual, "estimate");
  return {
    name: "beam",
    // The same as yes / (yes + no), without adding two very large numbers.
    layer: beamLayer(yes ? 1 / (1 + no / yes) : 0),
    label: [
      `A beam of light splits in two, up for Yes and down for No. ${say(market.readings[0]!)}. ${say(market.readings[1]!)}.`,
      estimate &&
        `A separate estimate, not a market price and not drawn: ${say(estimate)}.`,
    ]
      .filter(Boolean)
      .join(" "),
    reading: market.readings[0],
  };
};
