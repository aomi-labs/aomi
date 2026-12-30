import { resize } from "./paint";
import { blend, DEEP, MID, WARM, type Colour } from "./pearl";

/** The evening sky, its film grain and the one large pearl, in one pass. */
const VERTEX = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;

/** Grain, and the pearl of pearlAt in pearl.tsx with colours that sway. */
export const NACRE = `float film=1.;
float sq(float x){return x*x;}
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 nacre(vec2 e,float drift){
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
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size;    // pixels
uniform vec3 pearl;   // x and y from the middle, then the radius, in units
uniform float roll,time,dots;
uniform vec3 deep,mid,warm,accent;
out vec4 result;
const vec3 GLOW=vec3(.30,.27,.27);
${NACRE}
vec2 turn(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x+s*p.y,c*p.y-s*p.x);}
void lamp(inout vec3 c,vec3 col,vec2 uv,vec2 p,float r,float o){c=mix(c,col,o*(1.-smoothstep(0.,1.,length((uv-p)*vec2(1.,.8))/r)));}
vec3 sky(vec2 uv){
  vec3 c=mid;
  lamp(c,deep,uv,vec2(.0,1.05),.95,.9);
  lamp(c,mix(warm,mid,.10),uv,vec2(1.13,-.08),.42,.85);
  lamp(c,accent,uv,vec2(1.16,-.10),.30,.7);
  return c*vec3(.90,.905,.92);
}
// The large pearl also has a warm second shine.
vec3 pearlAt(vec2 e){return nacre(e,time*.2)+exp(-(sq(e.x-.68)+sq(e.y+.54))*90.)*.157;}
void main(){
  float unit=min(size.y,size.x*.92);
  vec2 uv=gl_FragCoord.xy/size,p=(gl_FragCoord.xy-.5*size)/unit;
  vec3 c=sky(uv);
  float away=0.;
  if(pearl.z>.002){
    film=.4; // the whole page, not only the pearl
    vec2 e=(p-pearl.xy)/pearl.z;
    float d=length(e),big=smoothstep(.55,.9,pearl.z),edge=fwidth(d)+1e-5;
    away=max(d-1.,0.);
    c+=GLOW*exp(-away*mix(4.2,9.,big))*mix(.36,.55,big);
    if(d<1.+edge)c=mix(c,pearlAt(turn(e,roll)*mix(1.,.97,big)),1.-smoothstep(-edge,edge,d-1.));
  }
  // A soft shoulder, then grain that is strongest in the middle tones.
  c=mix(c,1.-exp(-c*1.75),smoothstep(.72,1.35,max(c.r,max(c.g,c.b)))*.6);
  float l=clamp(dot(c,vec3(.3,.6,.1)),0.,1.);
  float g=hash(floor(gl_FragCoord.xy*max(dots,.67))+floor(time*12.)*17.)-.5;
  c+=g*.34*mix(.45,1.,pearl.z>.002?exp(-away*2.5):0.)*film*.135*(.45+2.2*l*(1.-l));
  result=vec4(c,1.);
}`;

const ACCENT: Colour = [201, 143, 136];
/** What each colour moves towards as the page gets a little paler. */
const PALE: readonly (readonly [string, Colour, Colour])[] = [
  ["deep", DEEP, [169, 191, 221]],
  ["mid", MID, [183, 202, 228]],
  ["warm", WARM, [220, 195, 194]],
  ["accent", ACCENT, ACCENT],
];

type SkyFrame = {
  width: number;
  height: number;
  /** Seconds. */
  time: number;
  /** 0 to 1. The pages only use a few hundredths. */
  pale: number;
  pearl: { x: number; y: number; r: number; turn: number };
  /** 1 is full sharpness. */
  quality: number;
};
export type Sky = { paint: (frame: SkyFrame) => void; release: () => void };

/** Each canvas uses one full-screen triangle and its own fragment shader. */
export function shaderProgram(gl: WebGL2RenderingContext, fragment: string) {
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindVertexArray(gl.createVertexArray());
  return (name: string) => gl.getUniformLocation(program, name);
}

/** Returns nothing when the browser has no WebGL. The page then keeps its CSS
 * gradient, and the pearl is painted without it. */
export function createSky(canvas: HTMLCanvasElement): Sky | undefined {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
  if (!gl) return;
  const at = shaderProgram(gl, FRAGMENT);
  const release = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
  if (!at) {
    release();
    return;
  }
  const size = at("size");
  const pearl = at("pearl");
  const roll = at("roll");
  const time = at("time");
  const dots = at("dots");
  const colours = PALE.map(([name, from, to]) => [at(name), from, to] as const);
  return {
    release,
    paint({ width, height, time: seconds, pale, pearl: ball, quality }) {
      const scale =
        quality *
        Math.min(
          1.5,
          window.devicePixelRatio || 1,
          Math.sqrt(5e6 / (width * height)),
        );
      const w = Math.max(1, Math.round(width * scale));
      const h = Math.max(1, Math.round(height * scale));
      resize(canvas, w, h);
      const unit = Math.min(height, width * 0.92);
      gl.viewport(0, 0, w, h);
      gl.uniform2f(size, w, h);
      gl.uniform3f(
        pearl,
        (ball.x - width / 2) / unit,
        (height / 2 - ball.y) / unit,
        ball.r / unit,
      );
      gl.uniform1f(roll, ball.turn);
      gl.uniform1f(time, seconds);
      gl.uniform1f(dots, 1 / scale);
      for (const [place, from, to] of colours) {
        const [r, g, b] = blend(from, to, pale);
        gl.uniform3f(place, r / 255, g / 255, b / 255);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
