import type { View } from "../canvas";
import { smooth } from "../paint";
import { AIR, DEEP, LIGHT, MID, WARM, type Colour } from "../pearl";

/** Pictures with light, water or chrome in them are painted on the graphics
 * card, on one hidden canvas they share, and copied into place. */
const VERTEX = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;

const vec = (colour: Colour) =>
  `vec3(${colour.map((part) => (part / 255).toFixed(4)).join()})`;

const HEAD = `#version 300 es
precision highp float;
uniform vec2 origin;   // the picture's middle, in pixels
uniform float unit;    // pixels in one unit
uniform float value,time,lean,dots;
out vec4 result;
const float TAU=6.2831853;
const vec3 DEEP=${vec(DEEP)},MID=${vec(MID)},AIR=${vec(AIR)},WARM=${vec(WARM)},ACCENT=${vec([201, 143, 136])},LIGHT=${vec(LIGHT)};
float film=1.;
float sq(float x){return x*x;}
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*noise(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.1;a*=.5;}return s;}
vec2 turn(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x+s*p.y,c*p.y-s*p.x);}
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
`;
const TAIL = `
void main(){
  vec4 c=picture((gl_FragCoord.xy-origin)/unit);
  c.rgb=mix(c.rgb,1.-exp(-c.rgb*1.75),smoothstep(.8,1.4,max(c.r,max(c.g,c.b)))*.6);
  float l=clamp(dot(c.rgb,vec3(.3,.6,.1)),0.,1.);
  float n=hash(floor(gl_FragCoord.xy*max(dots,.67))+floor(time*12.)*17.)-.5;
  c.rgb+=n*film*.042*(.45+2.2*l*(1.-l));
  float a=clamp(c.a,0.,1.);
  result=vec4(clamp(c.rgb,0.,1.)*a,a);
}`;

const UNIFORMS = ["origin", "unit", "value", "time", "lean", "dots"] as const;
type Program = {
  program: WebGLProgram;
  at: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
};
type Bench = {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  /** null for a shader that this graphics card refuses. */
  programs: Map<string, Program | null>;
};
let bench: Bench | null | undefined;

function openBench(): Bench | null {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { antialias: false });
  if (!gl) return null;
  gl.bindVertexArray(gl.createVertexArray());
  canvas.addEventListener("webglcontextlost", () => {
    // The next frame opens a new one.
    if (bench?.canvas === canvas) bench = undefined;
  });
  return { canvas, gl, programs: new Map() };
}

function compile(gl: WebGL2RenderingContext, source: string): Program | null {
  const program = gl.createProgram();
  for (const [kind, text] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, HEAD + source + TAIL],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  const at = {} as Program["at"];
  for (const name of UNIFORMS) at[name] = gl.getUniformLocation(program, name);
  return { program, at };
}

export type Glass = {
  /** Defines `vec4 picture(vec2 p)`: a colour and how solid it is. p is in
   * units from the middle, and y runs up. */
  source: string;
  /** Left, bottom, right and top of what it paints, in units. */
  edges: readonly [number, number, number, number];
};

/** Paints one picture around x and y. Returns false when the browser cannot,
 * so the caller can draw it in plain lines. */
export function paintGlass(
  { context, width, height, time, lean }: View,
  { source, edges }: Glass,
  place: { x: number; y: number; unit: number; value: number; shown: number },
): boolean {
  if (bench === undefined) bench = openBench();
  if (!bench || bench.gl.isContextLost()) return false;
  const { canvas, gl, programs } = bench;
  if (!programs.has(source)) programs.set(source, compile(gl, source));
  const own = programs.get(source);
  if (!own) return false;

  const { x, y, unit } = place;
  const left = Math.max(0, x + edges[0] * unit);
  const right = Math.min(width, x + edges[2] * unit);
  const top = Math.max(0, y - edges[3] * unit);
  const bottom = Math.min(height, y - edges[1] * unit);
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
  gl.useProgram(own.program);
  gl.uniform2f(own.at.origin, (x - left) * scale, (bottom - y) * scale);
  gl.uniform1f(own.at.unit, unit * scale);
  gl.uniform1f(own.at.value, place.value);
  gl.uniform1f(own.at.time, time);
  gl.uniform1f(own.at.lean, lean);
  gl.uniform1f(own.at.dots, 1 / scale);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  context.save();
  context.globalAlpha = smooth(place.shown * 1.6 - 0.3);
  context.drawImage(canvas, left, top, right - left, bottom - top);
  context.restore();
  return true;
}
